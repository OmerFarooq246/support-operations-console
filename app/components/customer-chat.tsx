"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { errorMessage, post, request, RequestError, useResource } from "./api";
import type { Customer, MessageResult, Session } from "./api";
import { Badge, Mark, Notice } from "./presentation";
import { Shell } from "./shell";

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
  const session = useResource<{ session: Session | null }>("/api/session");
  const customers = useResource<{ customers: Customer[] }>("/api/demo/session");
  const current = session.data?.session;
  const customer = current?.role === "customer" ? current : null;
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
      await request("/api/session", { method: "DELETE" });
      if (customer) saveConversation(customer.subject, { turns: [] });
      await session.refresh();
    } catch (error) {
      setError(errorMessage(error, "Couldn’t sign out. Try again."));
    }
  }

  return <Shell mode="customer" sessionLabel={customer && (customers.data?.customers.find(({ id }) => id === customer.subject)?.displayName ?? "Customer session") || undefined} onSignOut={signOut}>
    <div className="page-heading" data-enter><div><h1>Customer support chat</h1><p>Ask about an order, request a refund, or cancel an order before it ships.</p></div></div>
    {error && <Notice error>{error}</Notice>}
    {!session.data && session.error ? <Notice error>Couldn’t check your session. <button className="text-button" onClick={session.refresh}>Try again</button></Notice>
      : !session.data ? <p role="status">Checking session…</p>
      : customer ? <Chat key={customer.subject} userId={customer.subject} onSessionLost={session.refresh} />
      : <section className="panel entry-panel customer-entry" aria-labelledby="customer-access">
        <Mark variant="chat" /><h2 id="customer-access">Start a support chat</h2>
        <p>Choose a seeded customer to try the chat with their orders.</p>
        {current?.role === "reviewer" && <Notice>Starting a chat will replace your reviewer session in this browser.</Notice>}
        {customers.error ? <Notice error>{errorMessage(customers.error, "Couldn’t load demo customers.")} <button className="text-button" onClick={customers.refresh}>Try again</button></Notice>
          : customers.data ? (customers.data.customers.length ? <form className="entry-form" onSubmit={signIn}>
            <label htmlFor="customer">Demo customer</label>
            <select id="customer" name="userId" required>
              <option value="">Choose a customer</option>
              {customers.data.customers.map(({ id, displayName }) => <option key={id} value={id}>{displayName}</option>)}
            </select>
            <button className="button primary" disabled={changing}>{changing ? "Opening chat…" : "Start chat"} <span aria-hidden="true">→</span></button>
          </form> : <Notice>No demo customers are available.</Notice>) : <p role="status">Loading customers…</p>}
      </section>}
  </Shell>;
}

function Chat({ userId, onSessionLost }: { userId: string; onSessionLost: () => void }) {
  const [conversation, setConversation] = useState(() => readConversation(userId));
  const [message, setMessage] = useState("");
  const [activity, setActivity] = useState<"idle" | "sending" | "processing" | "retry">("idle");
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (conversation.turns.length || conversation.pending) end.current?.scrollIntoView({ block: "nearest" });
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

  return <section className="panel chat-panel" aria-labelledby="conversation-title">
    <div className="panel-bar">
      <h2 id="conversation-title">Conversation</h2>
      {!!conversation.turns.length && !conversation.pending && <button className="button secondary" onClick={() => { update({ turns: [] }); setMessage(""); input.current?.focus(); }}>Start new chat</button>}
    </div>
    <div className="transcript" role="log" aria-label="Chat messages" aria-relevant="additions text">
      {!conversation.turns.length && !conversation.pending && <div className="chat-welcome">
        <Mark variant="chat" />
        <h3>Order support</h3><p>Include the order number if you’re asking about a specific order.</p>
        <div className="prompt-list">{prompts[userId]?.map((prompt) => <button className="button secondary" type="button" key={prompt} onClick={() => { setMessage(prompt); input.current?.focus(); }}>{prompt} <span aria-hidden="true">↗</span></button>)}</div>
      </div>}
      {conversation.turns.map(({ sent, result }) => <div key={sent.key} className="turn">
        <div className="bubble customer-bubble"><strong>You</strong><p>{sent.message}</p></div>
        <div className="bubble"><div className="bubble-title"><strong>Support</strong><Badge status={result.status} /></div><p>{result.reply ?? "No reply was recorded for this request."}</p></div>
      </div>)}
      {conversation.pending && <div className="turn"><div className="bubble customer-bubble"><strong>You</strong><p>{conversation.pending.message}</p></div></div>}
      <div ref={end} />
    </div>
    <form className="composer" onSubmit={submit}>
      {error && <Notice error>{error}</Notice>}
      {conversation.pending ? <div className="pending-message">
        <p role="status">{activity === "sending" ? "Waiting for support…" : activity === "processing" ? "The support agent is still processing your message." : "This message is awaiting a response."}</p>
        {activity !== "sending" && <button type="button" className="button secondary" onClick={() => { if (conversation.pending) void send(conversation.pending, false); }}>{activity === "retry" ? "Retry message" : "Check status"}</button>}
      </div> : <>
        <label htmlFor="support-message">Your message</label>
        <div className="composer-input">
          <textarea id="support-message" ref={input} value={message} maxLength={4000} rows={3} required onChange={(event) => setMessage(event.target.value)} placeholder="Enter your order question or request" />
          <button className="button primary" disabled={!message.trim()}>Send message <span aria-hidden="true">↑</span></button>
        </div>
      </>}
    </form>
  </section>;
}
