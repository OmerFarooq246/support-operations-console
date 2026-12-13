"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { errorMessage, post, request, RequestError, useResource } from "./api";
import type { Decision, Escalation, Queue, QueueItem, RequestDetail, Session } from "./api";
import { Badge, label, Mark, money, Notice, rationale, statuses, Timestamp } from "./presentation";
import { ReviewDetail } from "./review-detail";
import { Shell } from "./shell";

export function ReviewerConsole() {
  const session = useResource<{ session: Session | null }>("/api/session");
  const active = session.data?.session?.role === "reviewer";
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const [accessError, setAccessError] = useState("");
  const detailPanel = useRef<HTMLElement>(null);
  const [signingIn, setSigningIn] = useState(false);
  const query = new URLSearchParams({ page: String(page) });
  if (filter !== "all") query.set("status", filter);
  const queue = useResource<Queue>(active ? `/api/support/requests?${query}` : null, 10_000);
  const requestId = selected;
  const detail = useResource<{ request: RequestDetail }>(active && requestId ? `/api/support/requests/${requestId}` : null, 5_000);
  const accessLost = [queue.error, detail.error].some((error) => error instanceof RequestError && error.accessLost);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSigningIn(true);
    setAccessError("");
    try {
      await post("/api/demo/session", { role: "reviewer", accessSecret: new FormData(form).get("accessSecret") });
      form.reset();
      await session.refresh();
      await queue.refresh();
    } catch (error) {
      setAccessError(errorMessage(error, "Couldn’t sign in. Try again."));
    } finally {
      setSigningIn(false);
    }
  }

  async function signOut() {
    setAccessError("");
    try {
      await request("/api/session", { method: "DELETE" });
      setSelected(undefined);
      await session.refresh();
    } catch (error) {
      setAccessError(errorMessage(error, "Couldn’t sign out. Try again."));
    }
  }

  function changeQueue(nextFilter: string, nextPage: number) {
    setFilter(nextFilter);
    setPage(nextPage);
    setSelected(undefined);
  }

  function selectRequest(id: string) {
    setSelected(id);
    if (window.matchMedia("(max-width: 620px)").matches) {
      detailPanel.current?.focus({ preventScroll: true });
      detailPanel.current?.scrollIntoView({ block: "start" });
    }
  }

  function applyDecision(escalation: Escalation, id: string) {
    const status = escalation.status === "approved" ? "executed"
      : escalation.status === "pending" ? "escalated" : escalation.status;
    const reason = escalation.outcome?.reason ?? null;
    detail.update(({ request: item }) => ({ request: { ...item, escalation, status, reason } }));
    queue.update((current) => ({
      ...current,
      requests: current.requests.flatMap((item) => item.id !== id ? [item]
        : filter === "all" || status === filter ? [{ ...item, status, reason, escalation }] : []),
    }));
    // Keep the completed request open if it disappears from the pending filter.
    setSelected(id);
    void detail.refresh();
    void queue.refresh();
  }

  return (
    <Shell mode="reviewer" sessionLabel={active && !accessLost ? "Reviewer session" : undefined} onSignOut={signOut}>
      <div className="page-heading" data-enter>
        <div><h1>Support review queue</h1><p>Review escalated requests and see how the agent handled refunds and cancellations.</p></div>
        {active && !accessLost && <button className="button secondary" onClick={() => { void queue.refresh(); void detail.refresh(); }}><span className="refresh-symbol" aria-hidden="true">↻</span> Refresh queue</button>}
      </div>
      {accessError && active && !accessLost && <Notice error>{accessError}</Notice>}
      {!session.data && session.error ? <Notice error>Couldn’t check your session. <button className="text-button" onClick={session.refresh}>Try again</button></Notice>
        : !session.data ? <p role="status">Checking session…</p>
        : !active || accessLost ? (
          <div className="review-layout">
            <section className="panel entry-panel" aria-labelledby="reviewer-access">
              <Mark variant="lock" />
              <h2 id="reviewer-access">Reviewer access</h2>
              <p>Enter the demo reviewer access key to open the queue.</p>
              {session.data.session?.role === "customer" && <Notice>Signing in will replace your customer session in this browser.</Notice>}
              {accessLost && <Notice error>Your reviewer session expired or changed.</Notice>}
              <form onSubmit={signIn} className="entry-form">
                <label htmlFor="access-secret">Reviewer access key</label>
                <input id="access-secret" name="accessSecret" type="password" autoComplete="current-password" required maxLength={256} />
                {accessError && <Notice error>{accessError}</Notice>}
                <button className="button primary" disabled={signingIn}>{signingIn ? "Signing in…" : "Open review queue"} <span aria-hidden="true">→</span></button>
              </form>
            </section>
            <aside className="panel workflow-panel" aria-labelledby="workflow-heading">
              <h2 id="workflow-heading">How reviews work</h2>
              <ol className="workflow">
                <li><span className="workflow-node" aria-hidden="true">1</span><div><strong>Read the request</strong><p>See what the customer asked and why the agent escalated it.</p></div></li>
                <li><span className="workflow-node" aria-hidden="true">2</span><div><strong>Check the order</strong><p>Compare the proposed action with the latest order and payment details.</p></div></li>
                <li><span className="workflow-node" aria-hidden="true">3</span><div><strong>Record a decision</strong><p>Approval runs the action after the server rechecks eligibility.</p></div></li>
              </ol>
              <Link className="arrow-link" href="/chat">Open customer chat <span aria-hidden="true">↗</span></Link>
            </aside>
          </div>
        ) : (
          <div className="review-layout">
            <section className="panel queue-panel" aria-labelledby="request-list">
              <div className="panel-bar">
                <h2 id="request-list">Requests</h2>
                <select aria-label="Filter requests by outcome" value={filter} onChange={(event) => changeQueue(event.target.value, 1)}>
                  <option value="all">All outcomes</option>
                  {Object.entries(statuses).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </div>
              {!!queue.error && <div className="panel-message"><Notice error>{errorMessage(queue.error, "Couldn’t refresh requests. Try refreshing the queue.")}</Notice></div>}
              {queue.data ? queue.data.requests.length ? (
                <ul className="queue-list">
                  {queue.data.requests.map((item) => (
                    <li key={item.id}><QueueRow item={item} current={requestId === item.id} onSelect={() => selectRequest(item.id)} /></li>
                  ))}
                </ul>
              ) : <div className="panel-message"><p>No requests match this filter.</p></div>
                : !queue.error && <div className="panel-message" role="status">Loading requests…</div>}
              {queue.data && (page > 1 || queue.data.hasNext) && <div className="pagination">
                <button className="button secondary" disabled={page === 1} onClick={() => changeQueue(filter, page - 1)}>Previous</button>
                <span>Page {page}</span>
                <button className="button secondary" disabled={!queue.data.hasNext || page === 1000} onClick={() => changeQueue(filter, page + 1)}>Next</button>
              </div>}
            </section>
            <section className="panel detail-panel" aria-label="Request details" ref={detailPanel} tabIndex={-1}>
              {!!detail.error && <div className="panel-message"><Notice error>{errorMessage(detail.error, "Couldn’t refresh the request. Decisions are paused until the details reload.")}</Notice></div>}
              {detail.data ? <DecisionPanel key={detail.data.request.id} item={detail.data.request} stale={!!detail.error} onApply={applyDecision} onSessionLost={session.refresh} onRefresh={detail.refresh} />
                : !detail.error && <div className="detail-placeholder">
                  <Mark variant="file" />
                  <h2>{requestId ? "Loading request…" : "Request details"}</h2>
                  {!requestId && <p>Select a request to see its order, policy evidence, and activity.</p>}
                </div>}
            </section>
          </div>
        )}
    </Shell>
  );
}

function QueueRow({ item, current, onSelect }: { item: QueueItem; current: boolean; onSelect: () => void }) {
  return (
    <button className="queue-row" aria-current={current ? "true" : undefined} onClick={onSelect}>
      <span className="queue-row-top"><Badge status={item.status} escalation={item.escalation} showOrigin /><span className="order-ref">{item.orderId && `#${item.orderId}`}</span></span>
      <span className="queue-title">{item.message.text}</span>
      <span className="queue-reason">{rationale(item.reason) ?? item.customer.displayName}</span>
      <span className="queue-date"><Timestamp value={item.updatedAt} /></span>
    </button>
  );
}

function DecisionPanel({ item, stale, onApply, onSessionLost, onRefresh }: {
  item: RequestDetail;
  stale: boolean;
  onApply: (escalation: Escalation, requestId: string) => void;
  onSessionLost: () => void;
  onRefresh: () => void;
}) {
  const [confirmation, setConfirmation] = useState<{ decision: Decision; escalation: Escalation }>();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const current = item.escalation;
  const actionable = !stale && current?.status === "pending";
  const changed = confirmation && (!actionable || current.version !== confirmation.escalation.version);

  useEffect(() => {
    if (confirmation) dialog.current?.showModal();
  }, [confirmation]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmation || changed || saving) return;
    const { decision, escalation } = confirmation;
    setSaving(true);
    setFeedback(undefined);
    try {
      const { data: result } = await post<{ escalation: Escalation }>(`/api/support/escalations/${escalation.id}/decision`, { decision, version: escalation.version });
      onApply(result.escalation, item.id);
      setFeedback({ text: result.escalation.status === "approved" ? "Approved. The action was executed."
        : result.escalation.status === "rejected" ? "Rejected. The action was not executed."
        : "Approval was blocked because the proposal no longer passed the policy checks." });
    } catch (error) {
      if (error instanceof RequestError && error.status === 409 && error.body.escalation) {
        onApply(error.body.escalation, item.id);
        setFeedback({ text: `The review changed before your decision was recorded. Current status: ${label(error.body.escalation.status)}.` });
      } else {
        if (error instanceof RequestError && error.accessLost) onSessionLost();
        onRefresh();
        setFeedback({ text: errorMessage(error, "Couldn’t confirm your decision. Check the latest review status before trying again."), error: true });
      }
    } finally {
      dialog.current?.close();
      setSaving(false);
    }
  }

  return <>
    <ReviewDetail item={item} feedback={feedback} decide={actionable ? (decision) => setConfirmation({ decision, escalation: current }) : undefined} />
    <dialog ref={dialog} className="decision-dialog" aria-labelledby="confirm-title"
      onClose={() => setConfirmation(undefined)} onCancel={(event) => { if (saving) event.preventDefault(); }}>
      {confirmation && <form onSubmit={submit}>
        <h2 id="confirm-title">{confirmation.decision === "approve" ? "Approve this action?" : "Reject this action?"}</h2>
        <p>{confirmation.decision === "approve"
          ? `Approve the ${confirmation.escalation.action}${confirmation.escalation.amountMinor === null ? "" : ` of ${money(confirmation.escalation.amountMinor)}`}${item.order ? ` for order #${item.order.id}` : ""}. The server will recheck eligibility before executing it.`
          : "This closes the pending review without executing the proposed action."}</p>
        {changed && !saving && <Notice>The review changed. Close this dialog to see the latest state.</Notice>}
        <div className="button-row">
          <button type="button" className="button secondary" autoFocus disabled={saving} onClick={() => dialog.current?.close()}>Back to request</button>
          <button className={`button ${confirmation.decision === "approve" ? "primary" : "danger"}`} disabled={saving || !!changed}>{saving ? "Saving decision…" : confirmation.decision === "approve" ? "Confirm approval" : "Confirm rejection"}</button>
        </div>
      </form>}
    </dialog>
  </>;
}
