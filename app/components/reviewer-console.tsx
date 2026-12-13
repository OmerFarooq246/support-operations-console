"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { RequestStatus } from "@/generated/prisma/enums";
import { errorMessage, post, request, RequestError, useResource } from "./api";
import type { Decision, Escalation, Queue, QueueItem, RequestDetail } from "./api";
import { Badge, label, Mark, money, Notice, rationale, statuses, Timestamp } from "./presentation";
import { ReviewDetail } from "./review-detail";
import { ReviewerShell } from "./shell";

type QueueFilter = "all" | RequestStatus;

const outcomeFilters: [QueueFilter, string][] = [
  ["all", "All outcomes"],
  ...(Object.entries(statuses) as [RequestStatus, string][]),
];

export function ReviewerConsole() {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string>();
  const [accessError, setAccessError] = useState("");
  const detailPanel = useRef<HTMLElement>(null);
  const query = new URLSearchParams({ page: String(page) });
  if (filter !== "all") query.set("status", filter);
  const queue = useResource<Queue>(`/api/support/requests?${query}`, 10_000);
  const requestId = selected;
  const detail = useResource<{ request: RequestDetail }>(requestId ? `/api/support/requests/${requestId}` : null, 5_000);
  const accessLost = [queue.error, detail.error].some((error) => error instanceof RequestError && error.accessLost);

  useEffect(() => {
    if (accessLost) window.location.replace("/login");
  }, [accessLost]);

  async function signOut() {
    setAccessError("");
    try {
      await request("/api/session?role=reviewer", { method: "DELETE" });
      window.location.replace("/login");
    } catch (error) {
      setAccessError(errorMessage(error, "Couldn’t sign out. Try again."));
    }
  }

  function changePage(nextPage: number) {
    setPage(nextPage);
    setSelected(undefined);
  }

  function changeFilter(nextFilter: QueueFilter) {
    if (filter === nextFilter) return;
    setFilter(nextFilter);
    changePage(1);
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
    <ReviewerShell signedIn={!accessLost} onSignOut={signOut}>
      <div className="page-heading" data-enter>
        <div><h1>Review Queue</h1><p>Review escalations and track request outcomes.</p></div>
        {!accessLost && <button className="button secondary" onClick={() => { void queue.refresh(); void detail.refresh(); }}><span className="refresh-symbol" aria-hidden="true">↻</span> Refresh queue</button>}
      </div>
      {accessError && !accessLost && <Notice error>{accessError}</Notice>}
      {accessLost ? <p role="status">Opening reviewer sign-in…</p> : (
        <>
          <div className="queue-filters" role="group" aria-labelledby="queue-filter-label">
            <span id="queue-filter-label">Filter by outcome</span>
            <div className="filter-chips">
              {outcomeFilters.map(([value, title]) => (
                <button key={value} type="button" className={`filter-chip badge-${value}`}
                  aria-pressed={filter === value} aria-controls="request-list"
                  onClick={() => changeFilter(value)}>
                  {value !== "all" && <i aria-hidden="true" />}{title}
                </button>
              ))}
            </div>
          </div>
          <div className="review-layout">
            <section id="request-list" className="panel queue-panel" aria-labelledby="requests-heading">
              <div className="panel-bar">
                <h2 id="requests-heading">{filter === "all" ? "Requests" : statuses[filter]}</h2>
                {queue.data && <span className="queue-page-count">{queue.data.requests.length} on this page</span>}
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
                <button className="button secondary" disabled={page === 1} onClick={() => changePage(page - 1)}>Previous</button>
                <span>Page {page}</span>
                <button className="button secondary" disabled={!queue.data.hasNext || page === 1000} onClick={() => changePage(page + 1)}>Next</button>
              </div>}
            </section>
            <section className="detail-panel" aria-label="Request details" ref={detailPanel} tabIndex={-1}>
              {!!detail.error && <Notice error>{errorMessage(detail.error, "Couldn’t refresh the request. Decisions are paused until the details reload.")}</Notice>}
              {detail.data ? <DecisionPanel key={detail.data.request.id} item={detail.data.request} stale={!!detail.error} onApply={applyDecision} onSessionLost={() => window.location.replace("/login")} onRefresh={detail.refresh} />
                : !detail.error && <div className="panel detail-placeholder">
                  <Mark variant="file" />
                  <h2>{requestId ? "Loading request…" : "Request details"}</h2>
                  {!requestId && <p>Select a request to see the customer message, policy decision, and order details.</p>}
                </div>}
            </section>
          </div>
        </>
      )}
    </ReviewerShell>
  );
}

function QueueRow({ item, current, onSelect }: { item: QueueItem; current: boolean; onSelect: () => void }) {
  return (
    <button className="queue-row" aria-current={current ? "true" : undefined} onClick={onSelect}>
      <span className="queue-row-top"><Badge status={item.status} escalation={item.escalation} showOrigin /><span className="order-ref">{item.orderId && `#${item.orderId}`}</span></span>
      <span className="queue-title">{item.message.text}</span>
      <span className="queue-reason">{rationale(item.reason) ?? item.customer.displayName}</span>
      <span className="queue-date"><span>Updated</span><Timestamp value={item.updatedAt} /></span>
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
