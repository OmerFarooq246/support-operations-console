"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { errorMessage, post, request, RequestError, useResource } from "./api";
import type { Customer, MessageResult, Session } from "./api";
import { Badge, Mark, Notice } from "./presentation";
import { CustomerShell } from "./shell";

type Submission = { key: string; message: string; conversationId?: string };
type Conversation = {
  id?: string;
  pending?: Submission;
  turns: { sent: Submission; result: MessageResult }[];
};

const chatKey = "support-ops-chat";
const prompts: Record<string, string[]> = {
  "demo-customer-1": ["What’s the status of order 1044?", "Refund order 1045.", "Cancel order 1041."],
  "demo-customer-2": ["What’s the status of order 2041?", "Refund order 2041.", "What’s your refund policy?"],
};

function readConversation(userId: string): Conversation {
  try {
    const saved = JSON.parse(sessionStorage.getItem(chatKey) ?? "null");
    if (saved?.userId === userId && Array.isArray(saved.conversation?.turns)) return saved.conversation;
  } catch {
    // A private browsing policy may disable session storage.
  }
  return { turns: [] };
}

function saveConversation(userId: string, conversation: Conversation) {
  try {
    sessionStorage.setItem(chatKey, JSON.stringify({ userId, conversation }));
  } catch {
    // The active chat continues in memory when storage is unavailable.
  }
}

export function CustomerChat() {
  const session = useResource<{ session: Session | null }>("/api/session?role=customer");
  const customers = useResource<{ customers: Customer[] }>("/api/demo/session");
  const customer = session.data?.session;
  const [error, setError] = useState("");
  const [changing, setChanging] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setChanging(true);
    try {
      await post("/api/demo/session", { role: "customer", userId: new FormData(event.currentTarget).get("userId") });
      await session.refresh();
    } catch (error) {
      setError(errorMessage(error, "Couldn’t start the chat. Try again."));
    } finally {
      setChanging(false);
    }
  }

  async function signOut() {
    setError("");
    try {
      await request("/api/session?role=customer", { method: "DELETE" });
      if (customer) saveConversation(customer.subject, { turns: [] });
      await session.refresh();
    } catch (error) {
      setError(errorMessage(error, "Couldn’t end your session. Try again."));
    }
  }

  const displayName = customer && (customers.data?.customers.find(({ id }) => id === customer.subject)?.displayName ?? "Customer");
  return <CustomerShell customer={displayName || undefined} onSignOut={signOut}>
    {error && <Notice error>{error}</Notice>}
    {!session.data && session.error ? <Notice error>Couldn’t check your session. <button className="text-button" onClick={session.refresh}>Try again</button></Notice>
      : !session.data ? <p role="status">Checking session…</p>
      : customer ? <Chat key={customer.subject} userId={customer.subject} onSessionLost={session.refresh} />
      : <section className="panel entry-panel customer-entry" aria-labelledby="customer-access">
        <Mark variant="chat" /><h1 id="customer-access">Get help with an order</h1>
        <p>Try the customer portal with a demo customer’s orders.</p>
        {customers.error ? <Notice error>{errorMessage(customers.error, "Couldn’t load demo customers.")} <button className="text-button" onClick={customers.refresh}>Try again</button></Notice>
          : customers.data ? (customers.data.customers.length ? <form className="entry-form" onSubmit={signIn}>
            <label htmlFor="customer">Demo customer</label>
            <select id="customer" name="userId" required>
              <option value="">Choose a customer</option>
              {customers.data.customers.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}
            </select>
            <button className="button primary" disabled={changing}>{changing ? "Opening chat…" : "Continue as customer"} <span aria-hidden="true">→</span></button>
          </form> : <Notice>No demo customers are available.</Notice>) : <p role="status">Loading customers…</p>}
      </section>}
  </CustomerShell>;
}

function Chat({ userId, onSessionLost }: { userId: string; onSessionLost: () => void }) {
  const [conversation, setConversation] = useState(() => readConversation(userId));
  const [message, setMessage] = useState("");
  const [activity, setActivity] = useState<"idle" | "sending" | "processing" | "retry">("idle");
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (transcript.current && (conversation.turns.length || conversation.pending)) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [conversation]);

  function update(next: Conversation) {
    saveConversation(userId, next);
    setConversation(next);
  }

  async function send(submission: Submission, starting: boolean) {
    if (activity === "sending") return;
    if (starting) {
      update({ ...conversation, pending: submission });
      setMessage("");
    }
    setActivity("sending");
    setError("");
    try {
      const { data: result, status } = await post<MessageResult>("/api/messages", {
        userId, message: submission.message, conversationId: submission.conversationId,
      }, { "Idempotency-Key": submission.key });
      if (status === 202) {
        setActivity("processing");
      } else {
        update({ id: result.conversationId, turns: [...conversation.turns, { sent: submission, result }] });
        setActivity("idle");
      }
    } catch (error) {
      setError(errorMessage(error, "Couldn’t confirm the response. Retry to check the same message."));
      setActivity("retry");
      if (error instanceof RequestError && error.accessLost) onSessionLost();
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = message.trim();
    if (text && !conversation.pending) void send({ key: crypto.randomUUID(), message: text, conversationId: conversation.id }, true);
  }

  function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!event.repeat && !conversation.pending && message.trim()) {
      event.currentTarget.form?.requestSubmit();
    }
  }

  function startNewChat() {
    update({ turns: [] });
    setMessage("");
    input.current?.focus();
  }

  const empty = !conversation.turns.length && !conversation.pending;
  return (
    <section className="chat-panel" aria-labelledby="conversation-title" data-enter>
      <header className="chat-toolbar">
        <h1 id="conversation-title">Order support</h1>
        <button className="button secondary" disabled={empty || !!conversation.pending} onClick={startNewChat}><span aria-hidden="true">+</span> New chat</button>
      </header>
      <div ref={transcript} className={`transcript${empty ? " transcript-empty" : ""}`} role="log" aria-label="Chat messages" aria-relevant="additions text">
        <div className="transcript-column">
          {empty && <div className="chat-welcome">
            <Mark variant="chat" />
            <h2>How can we help?</h2>
            <p>Track an order, request a refund, or cancel an order before it ships.</p>
            <div className="prompt-list">{prompts[userId]?.map((prompt) => (
              <button className="button secondary" type="button" key={prompt} onClick={() => { setMessage(prompt); input.current?.focus(); }}>
                {prompt} <span aria-hidden="true">↗</span>
              </button>
            ))}</div>
          </div>}
          {conversation.turns.map(({ sent, result }) => (
            <div key={sent.key} className="turn">
              <CustomerMessage message={sent.message} />
              <div className="support-message">
                <Mark />
                <div className="bubble">
                  <div className="bubble-title"><strong>Support assistant</strong><Badge status={result.status} /></div>
                  <p>{result.reply ?? "No reply was recorded for this request."}</p>
                </div>
              </div>
            </div>
          ))}
          {conversation.pending && <div className="turn"><CustomerMessage message={conversation.pending.message} /></div>}
        </div>
      </div>
      <form className="composer" onSubmit={submit}>
        <div className="composer-inner">
          {error && <Notice error>{error}</Notice>}
          {conversation.pending && <div className="pending-message">
            <p role="status">{activity === "sending" ? "Waiting for support…" : activity === "processing" ? "The support agent is still processing your message." : "This message is awaiting a response."}</p>
            {activity !== "sending" && <button type="button" className="button secondary" onClick={() => { if (conversation.pending) void send(conversation.pending, false); }}>{activity === "retry" ? "Retry message" : "Check status"}</button>}
          </div>}
          <label className="visually-hidden" htmlFor="support-message">Your message</label>
          <div className="composer-input">
            <textarea id="support-message" ref={input} value={message} maxLength={4000} rows={2} readOnly={!!conversation.pending}
              aria-describedby="composer-shortcuts" onChange={(event) => setMessage(event.target.value)} onKeyDown={handleComposerKey}
              placeholder={conversation.pending ? "Waiting for the current message" : "Ask about your order…"} />
            <button className="button primary send-button" aria-label="Send message" disabled={!message.trim() || !!conversation.pending}>
              <span aria-hidden="true">↑</span>
            </button>
          </div>
          <p className="composer-shortcuts" id="composer-shortcuts"><kbd>Enter</kbd> to send · <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line</p>
        </div>
      </form>
    </section>
  );
}

function CustomerMessage({ message }: { message: string }) {
  return <div className="bubble customer-bubble"><strong className="visually-hidden">You</strong><p>{message}</p></div>;
}
