import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "../api/client";
import type { ChatMessage } from "../api/types";

const GREETING = "Hi! Ask me how anything in FixTrack works: reporting problems, deadlines, escalation or roles.";

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null); // null = not loaded yet
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);

  // Load the saved conversation the first time the panel opens.
  useEffect(() => {
    if (!open || messages !== null) return;
    api.get<ChatMessage[]>("/chat/history").then(({ data }) => setMessages(data)).catch((e) => { setMessages([]); setError(errorMessage(e)); });
  }, [open, messages]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, busy]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    setError(""); setBusy(true); setText("");
    setMessages((m) => [...(m ?? []), { id: -Date.now(), role: "user", content: question, createdAt: new Date().toISOString() }]); // show it immediately
    try {
      const { data } = await api.post<ChatMessage>("/chat", { message: question });
      setMessages((m) => [...(m ?? []), data]);
    } catch (err) {
      setMessages((m) => (m ?? []).slice(0, -1)); // the server stored nothing, so remove the optimistic bubble
      setText(question);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!window.confirm("Clear this conversation?")) return;
    try {
      await api.delete("/chat/history");
      setMessages([]);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      {open && (
        <section className="chat-panel" aria-label="Assistant">
          <div className="chat-head">
            <span>FixTrack assistant</span>
            <span className="row">
              <button className="secondary small" onClick={clear} disabled={!messages?.length}>Clear</button>
              <button className="secondary small" onClick={() => setOpen(false)} aria-label="Close assistant">Close</button>
            </span>
          </div>
          <div className="chat-log" ref={log} aria-live="polite">
            {messages === null && <p className="muted">Loading...</p>}
            {messages && messages.length === 0 && <div className="msg assistant">{GREETING}</div>}
            {messages?.map((m) => <div key={m.id} className={`msg ${m.role}`}>{m.content}</div>)}
            {busy && <div className="msg assistant muted">Thinking...</div>}
          </div>
          {error && <div className="alert error" role="alert" style={{ margin: ".4rem .6rem 0" }}>{error}</div>}
          <form className="chat-form" onSubmit={send}>
            <input aria-label="Message" placeholder="Ask a question..." maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} disabled={busy} />
            <button type="submit" disabled={busy || !text.trim()}>Send</button>
          </form>
        </section>
      )}
      <button className="chat-fab" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "Hide assistant" : "Ask the assistant"}</button>
    </>
  );
}
