import OpenAI from "openai";
import fs from "node:fs";
import path from "node:path";

export const runtime = "nodejs";
export const maxDuration = 60;

let _client: OpenAI | null = null;
const getClient = () => (_client ??= new OpenAI());
const systemPrompt = fs.readFileSync(path.join(process.cwd(), "prompts", "system.md"), "utf-8");

const MAX_MESSAGE_LENGTH = 1000;

export async function POST(req: Request) {
  const { message, previousResponseId } = await req.json();

  if (typeof message !== "string" || !message.trim()) {
    return Response.json({ error: "Empty message" }, { status: 400 });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: "Message too long" }, { status: 400 });
  }

  const vectorStoreId = process.env.OPENAI_VECTOR_STORE_ID;
  if (!vectorStoreId) {
    return Response.json({ error: "Server not configured" }, { status: 500 });
  }

  const stream = getClient().responses.stream({
    model: process.env.OPENAI_MODEL || "gpt-5.6",
    // 'low' is the floor when file_search is attached — 'minimal'/'none' are rejected.
    reasoning: { effort: (process.env.OPENAI_REASONING_EFFORT as never) || "low" },
    // Optional: "priority" processing for lower latency (costs more). Unset = default.
    service_tier: (process.env.OPENAI_SERVICE_TIER as never) || undefined,
    instructions: systemPrompt,
    input: message.trim(),
    previous_response_id: typeof previousResponseId === "string" ? previousResponseId : undefined,
    tools: [{ type: "file_search", vector_store_ids: [vectorStoreId] }],
    // Keep chats server-side for 30 days so previous_response_id works across turns.
    store: true,
  });

  const t0 = Date.now();
  let ttft: number | null = null;

  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      try {
        for await (const event of stream) {
          if (event.type === "response.output_text.delta") {
            ttft ??= Date.now() - t0;
            send("delta", { text: event.delta });
          } else if (event.type === "response.completed") {
            send("done", { responseId: event.response.id });
            // Latency log — visible in Vercel function logs (and terminal in dev).
            const u = event.response.usage;
            console.log(
              JSON.stringify({
                tag: "chat-latency",
                model: event.response.model,
                effort: event.response.reasoning?.effort ?? null,
                ttftMs: ttft,
                totalMs: Date.now() - t0,
                inputTokens: u?.input_tokens,
                outputTokens: u?.output_tokens,
                reasoningTokens: u?.output_tokens_details?.reasoning_tokens,
                multiTurn: Boolean(previousResponseId),
              })
            );
          }
        }
      } catch (err) {
        console.error("chat stream error:", err);
        send("error", { message: "Something went wrong. Please try again." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
