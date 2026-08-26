"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

type Msg = { role: "user" | "assistant"; text: string; error?: boolean };

const SUGGESTIONS = [
  "What can help me sleep better?",
  "What are your best sellers?",
  "Something for my dog's joint health",
  "What's in Recovery, exactly?",
];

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
      <header className="header">
        <h1>
          Purica<span className="spark"> ✳</span> Assistant
        </h1>
        <p>Nature · Science · You</p>
      </header>

      <div className="messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="empty">
            <div className="mark">✳</div>
            <h2>How can we help you feel your best?</h2>
            <p>Ask about products, ingredients, or a wellness goal.</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}${m.error ? " error" : ""}`}>
            {m.role === "assistant" && m.text === "" ? (
              <span className="spores">
                <i />
                <i />
                <i />
              </span>
            ) : m.role === "assistant" ? (
              <ReactMarkdown
                components={{
                  a: (props) => <a {...props} target="_blank" rel="noopener" />,
                }}
              >
                {m.text}
              </ReactMarkdown>
            ) : (
              m.text
            )}
          </div>
        ))}
      </div>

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
          <button type="submit" disabled={busy || !input.trim()} aria-label="Send">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M8 13V3M8 3L3.5 7.5M8 3l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </form>
      </footer>
    </main>
  );
}
