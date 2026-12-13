"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, jsonPost, RequestError, sessionRequired, type ChatReply, type Customer } from "./api";
import { Status } from "./status";
import { Icon, Notice } from "./ui";

type Turn = {
  key: string;
  body: { userId: string; message: string; conversationId?: string };
  result?: ChatReply;
};

const commonSuggestions = ["Show my orders from yesterday", "My item arrived damaged."];
const demoOneSuggestions = [
  "Where is order #1044?", commonSuggestions[0], "Cancel order #1042", "Refund order #1045", commonSuggestions[1],
];

export function CustomerChat({ customer, history }: {
  customer: Customer;
  history: (ChatReply & { message: string })[];
}) {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const suggestions = customer.id === "demo-customer-1" ? demoOneSuggestions : commonSuggestions;
  const last = turns.at(-1);
  const unresolved = last && !last.result;
  const savedRequestIds = new Set(history.map(({ requestId }) => requestId));
  const transcript = [
    ...history.map(({ message, ...result }) => ({ key: result.requestId, message, result })),
    ...turns
      .filter(({ result }) => !result || !savedRequestIds.has(result.requestId))
      .map(({ key, body, result }) => ({ key, message: body.message, result })),
  ];

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns, error]);

  async function submitTurn(turn: Turn) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");

    const request = jsonPost(turn.body, { "Idempotency-Key": turn.key });
    const deadline = Date.now() + 65_000;
    try {
      while (!controller.signal.aborted && Date.now() < deadline) {
        const { data, status } = await api<ChatReply>("/api/messages", {
          ...request, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(38_000)]),
        });
        if (status !== 202) {
          setTurns((items) => items.map((item) => item.key === turn.key ? { ...item, result: data } : item));
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
      }
      if (!controller.signal.aborted) setError("Support is still processing your message. Retry to check for a reply.");
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (sessionRequired(failure) || (failure instanceof RequestError && failure.code === "identity_mismatch")) {
        window.location.replace("/chat?choose=1");
      } else {
        setError("Couldn’t get a reply. Retry to check this message again.");
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || unresolved || active.current) return;
    const turn: Turn = {
      key: crypto.randomUUID(),
      body: {
        userId: customer.id,
        message,
        conversationId: last?.result?.conversationId ?? history.at(-1)?.conversationId,
      },
    };
    setTurns((items) => [...items, turn]);
    setDraft("");
    void submitTurn(turn);
  }

  function fill(message: string) {
    setDraft(message);
    composer.current?.focus();
  }

  return (
    <div className="screen">
      <header className="topbar sticky">
        <div className="topbar-inner chat-frame">
          <div className="brand">
            <Link href="/chat?choose=1" className="button icon-button" aria-label="Choose a different customer"><Icon name="back" /></Link>
            <div><h1 className="title-small">Customer Support</h1><p className="small muted">Signed in as {customer.displayName}</p></div>
          </div>
          <nav className="inline" aria-label="Account actions">
            <Link href="/" className="button compact">Reviewer sign-in</Link>
          </nav>
        </div>
      </header>
      <main className="chat-frame chat-main">
        {transcript.length === 0 ? (
          <section className="chat-empty" aria-label="Suggested messages">
            <span className="symbol large"><Icon name="chat" size={24} /></span>
            <div className="stack tight"><h2>How can we help?</h2>
              <p className="muted">Ask about an order, request a cancellation or refund, or tell us what went wrong.</p></div>
            <div className="suggestions">
              {suggestions.map((message) => <button className="chip" key={message} onClick={() => fill(message)}>{message}</button>)}
            </div>
          </section>
        ) : (
          <section className="transcript stack" role="log" aria-label="Conversation">
            {transcript.map(({ key, message, result }) => (
              <div className="chat-turn stack" key={key}>
                <div className="bubble customer-bubble"><p>{message}</p></div>
                {result && (
                  <div className="bubble assistant-bubble">
                    <strong>Support assistant</strong>
                    <p>{result.reply ?? "A reply is pending."}</p>
                    {result.status !== "answered" && (
                      <div className="bubble-status">
                        <Status status={result.status} />
                        {result.status === "escalated" && <p className="small muted">The action is still pending reviewer approval.</p>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {busy && <p className="waiting" role="status"><Icon name="loading" size={15} className="spinner" />Support is working on your request…</p>}
            {error && last && <div className="inline"><Notice tone="error">{error}</Notice>
              <button className="button" onClick={() => void submitTurn(last)}>Retry message</button></div>}
            <div ref={end} />
          </section>
        )}
        <form className="panel composer" method="post" onSubmit={send}>
          <label className="field">
            <span>Message</span>
            <textarea ref={composer} rows={2} maxLength={4000} value={draft}
              placeholder="Ask about an order, cancellation, or refund…"
              onChange={(event) => setDraft(event.target.value)} />
          </label>
          <button type="submit" className="button primary" disabled={!draft.trim() || Boolean(unresolved)}>
            <Icon name="send" />Send message
          </button>
        </form>
      </main>
    </div>
  );
}
