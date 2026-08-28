"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import products from "@/lib/products.json";

type Msg = { role: "user" | "assistant"; text: string; error?: boolean };
type ProductInfo = { title: string; image: string | null; sizes: string | null; fromPrice: string };

const PRODUCTS = products as Record<string, ProductInfo>;

function productHandles(markdown: string): string[] {
  const seen = new Set<string>();
  for (const m of markdown.matchAll(/https:\/\/purica\.com\/products\/([a-z0-9-]+)/g)) {
    if (PRODUCTS[m[1]]) seen.add(m[1]);
  }
  return [...seen].slice(0, 3);
}

function ProductCard({ handle }: { handle: string }) {
  const p = PRODUCTS[handle];
  return (
    <a className="product-card" href={`https://purica.com/products/${handle}`} target="_blank" rel="noopener">
      <span className="thumb">{p.image && <img src={p.image} alt="" loading="lazy" />}</span>
      <span className="card-info">
        <span className="card-title">{p.title}</span>
        {p.sizes && <span className="card-meta">{p.sizes}</span>}
        <span className="card-cta">View product →</span>
      </span>
    </a>
  );
}

const SUGGESTIONS = [
  "What can help me sleep better?",
  "What are your best sellers?",
  "Something for my dog's joint health",
  "What's in Recovery, exactly?",
];

function Spark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 1.8 C12 6.8 17.2 12 22.2 12 C17.2 12 12 17.2 12 22.2 C12 17.2 6.8 12 1.8 12 C6.8 12 12 6.8 12 1.8 Z"
        fill="#fbdcb5"
      />
    </svg>
  );
}

export default function Chat() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const prevResponseId = useRef<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  const resting = messages.length === 0;

  function newChat() {
    setMessages([]);
    prevResponseId.current = undefined;
    setInput("");
    textareaRef.current?.focus();
  }

  function closePanel() {
    // The host page owns the iframe/modal; it listens for this and hides the panel.
    window.parent?.postMessage({ type: "purica-assistant:close" }, "*");
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setInput("");
    setMessages((m) => [...m, { role: "user", text: message }, { role: "assistant", text: "" }]);

    const patchLast = (patch: Partial<Msg> | ((prev: Msg) => Partial<Msg>)) =>
      setMessages((m) => {
        const last = m[m.length - 1];
        return [...m.slice(0, -1), { ...last, ...(typeof patch === "function" ? patch(last) : patch) }];
      });

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, previousResponseId: prevResponseId.current }),
      });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const raw of events) {
          const event = /^event: (.*)$/m.exec(raw)?.[1];
          const dataLine = /^data: (.*)$/m.exec(raw)?.[1];
          if (!event || !dataLine) continue;
          const data = JSON.parse(dataLine);
          if (event === "delta") {
            patchLast((prev) => ({ text: prev.text + data.text }));
          } else if (event === "done") {
            prevResponseId.current = data.responseId;
          } else if (event === "error") {
            patchLast({ text: data.message, error: true });
          }
        }
      }
    } catch {
      patchLast({ text: "Sorry — something went wrong. Please try again.", error: true });
    } finally {
      setBusy(false);
      textareaRef.current?.focus();
    }
  }

  return (
    <main className="panel">
      <header className={`hero ${resting ? "tall" : "compact"}`}>
        <div className="art" />
        <div className="scrim" />
        <div className="inner">
          <div className="brandrow">
            <div className="brand">
              <Spark size={resting ? 22 : 20} />
              <span className="wordmark">PURICA ASSISTANT</span>
            </div>
            {resting && (
              <button className="close" onClick={closePanel} aria-label="Close">
                ✕
              </button>
            )}
          </div>
          {resting ? (
            <h1>How can we help you feel your best?</h1>
          ) : (
            <div className="headerbtns">
              <button className="newchat" onClick={newChat}>
                NEW CHAT
              </button>
              <button className="close" onClick={closePanel} aria-label="Close">
                ✕
              </button>
            </div>
          )}
        </div>
      </header>

      {resting ? (
        <div className="resting">
          <p className="intro">Ask about a product, an ingredient, or a wellness goal — for you or your animals.</p>
          <span className="tryasking">TRY ASKING</span>
          <div className="suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)}>
                {s}
                <span className="arrow">→</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="messages" ref={scrollRef}>
          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="msg user">
                {m.text}
              </div>
            ) : (
              <div key={i} className={`msg assistant${m.error ? " error" : ""}`}>
                <div className="assistant-label">
                  <Spark size={13} />
                  <span>PURICA ASSISTANT</span>
                </div>
                {m.text === "" ? (
                  <span className="spores">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <>
                    <div className="assistant-body">
                      <ReactMarkdown
                        components={{
                          a: (props) => <a {...props} target="_blank" rel="noopener" />,
                        }}
                      >
                        {m.text}
                      </ReactMarkdown>
                    </div>
                    {!busy || i < messages.length - 1 ? (
                      <div className="product-cards">
                        {productHandles(m.text).map((h) => (
                          <ProductCard key={h} handle={h} />
                        ))}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            )
          )}
        </div>
      )}

      <footer className="composer">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            placeholder="Ask about a product or goal…"
            maxLength={1000}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${e.target.scrollHeight}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
          />
          <button type="submit" className="send" disabled={busy || !input.trim()} aria-label="Send">
            ↑
          </button>
        </form>
        {resting && <span className="disclaimer">Wellness guidance, not medical advice.</span>}
      </footer>
    </main>
  );
}
