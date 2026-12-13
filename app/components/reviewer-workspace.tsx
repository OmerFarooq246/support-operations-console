"use client";

import { useEffect, useState } from "react";
import type { ActionKind, RequestStatus } from "@/generated/prisma/enums";
import { api, sessionRequired, type CaseDetail, type QueueItem } from "./api";
import { ReviewDetail } from "./review-detail";
import { amount, humanize, reasonText } from "./review-format";
import { requestStatuses, Status } from "./status";
import { Icon, Notice } from "./ui";

type Queue = { requests: QueueItem[]; page: number; hasNext: boolean; pendingCounts: Record<ActionKind, number> };
const views = [
  { id: "pending", label: "Pending review" },
  { id: "completed", label: "Completed" },
  { id: "system", label: "System refusals & blocks" },
  { id: "reviewer", label: "Reviewer rejections" },
  { id: "all", label: "All requests" },
] as const;
const actions = [
  { id: "", label: "All escalations" },
  { id: "refund", label: "Refunds" },
  { id: "cancellation", label: "Cancellations" },
] as const;
const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short" });

export function ReviewerWorkspace() {
  const [view, setView] = useState<(typeof views)[number]["id"]>("pending");
  const [action, setAction] = useState<ActionKind | "">("");
  const [status, setStatus] = useState<RequestStatus | "">("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [queueResult, setQueueResult] = useState<{ key: string; data: Queue | "error" } | null>(null);
  const [caseResult, setCaseResult] = useState<{ key: string; data: CaseDetail | "error" } | null>(null);

  const query = new URLSearchParams({ view, page: String(page), pageSize: "20" });
  if (view === "all" && status) query.set("status", status);
  if (view === "pending" && action) query.set("action", action);
  const queueUrl = `/api/support/requests?${query}`;
  const queueKey = `${queueUrl}:${refresh}`;
  const queue = queueResult?.key === queueKey ? queueResult.data : null;
  const counts = queueResult?.data === "error" ? null : queueResult?.data.pendingCounts;
  const pendingCount = counts ? counts.refund + counts.cancellation : null;
  const caseId = selected ?? (queue && queue !== "error" ? queue.requests[0]?.id : undefined);
  const caseKey = `${caseId}:${refresh}`;
  const detail = caseResult?.key === caseKey ? caseResult.data : null;

  useEffect(() => {
    const controller = new AbortController();
    void api<Queue>(queueUrl, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setQueueResult({ key: queueKey, data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (sessionRequired(error)) window.location.replace("/?expired=1");
        else setQueueResult({ key: queueKey, data: "error" });
      });
    return () => controller.abort();
  }, [queueUrl, queueKey]);

  useEffect(() => {
    if (!caseId) return;
    const controller = new AbortController();
    void api<{ request: CaseDetail }>(`/api/support/requests/${caseId}`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setCaseResult({ key: caseKey, data: data.request });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (sessionRequired(error)) window.location.replace("/?expired=1");
        else setCaseResult({ key: caseKey, data: "error" });
      });
    return () => controller.abort();
  }, [caseId, caseKey]);

  function changePage(next: number) {
    setPage(next);
    setSelected(null);
    setMobileDetail(false);
  }

  function select(id: string) {
    setSelected(id);
    setMobileDetail(true);
  }

  function reload() {
    if (caseId) setSelected(caseId);
    setRefresh((value) => value + 1);
  }

  return (
    <main className={`frame wide workspace ${mobileDetail ? "show-detail" : ""}`}>
      <div className="review-overview stack">
        <h1>Escalation review</h1>
        <nav className="review-views" aria-label="Request views">
          {views.map(({ id, label }) => (
            <button key={id} type="button" className="button review-view" data-view={id} aria-pressed={view === id}
              onClick={() => { setView(id); changePage(1); }}>
              {label}{id === "pending" && pendingCount !== null && <span className="view-count">{pendingCount}</span>}
            </button>
          ))}
        </nav>
      </div>
      <section className="panel queue" aria-label="Request queue">
        <div className="queue-heading stack">
          <div className="split">
            <h2>{views.find(({ id }) => id === view)?.label}</h2>
            <button type="button" className="button icon-button" aria-label="Refresh request queue" onClick={reload}>
              <Icon name="refresh" />
            </button>
          </div>
          {view === "pending" && (
            <div className="action-filters" role="group" aria-label="Escalation type">
              {actions.map(({ id, label }) => (
                <button key={id} type="button" className="button compact" data-action={id || undefined} aria-pressed={action === id}
                  onClick={() => { setAction(id); changePage(1); }}>
                  {label}{counts && <span className="view-count">{id ? counts[id] : pendingCount}</span>}
                </button>
              ))}
            </div>
          )}
          {view === "all" && (
            <div className="queue-filter">
              <label className="visually-hidden" htmlFor="request-status">Filter requests by status</label>
              <select id="request-status" value={status}
                onChange={(event) => { setStatus(event.target.value as RequestStatus | ""); changePage(1); }}>
                <option value="">All statuses</option>
                {Object.entries(requestStatuses).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <Icon name="chevron" size={14} className="filter-chevron" />
            </div>
          )}
        </div>
        {queue === null ? <p className="queue-message muted" role="status"><Icon name="loading" size={15} className="spinner" />Loading requests…</p>
          : queue === "error" ? <div className="padded"><Notice tone="error">The queue couldn’t be loaded. Use refresh to try again.</Notice></div>
          : queue.requests.length === 0 ? (
            <div className="queue-message stack tight"><Icon name="inbox" size={24} />
              <strong>{view === "pending" ? "No pending escalations in this view" : "No matching requests"}</strong>
            </div>
          ) : (
            <ul className="queue-list">
              {queue.requests.map((item) => (
                <li key={item.id}>
                  <button type="button" className="queue-item" data-tone={requestStatuses[item.status].tone}
                    data-action={item.action ?? undefined} aria-current={caseId === item.id ? "true" : undefined}
                    onClick={() => select(item.id)}>
                    <div className="split">
                      <div className="inline queue-title">
                        {item.action && <span className="badge action-badge">{humanize(item.action)}</span>}
                        {item.orderId ? <strong>Order #{item.orderId}</strong>
                          : !item.action && <strong className="queue-preview">{item.message.text}</strong>}
                      </div>
                      <Status status={item.status} />
                    </div>
                    <p className="muted small">{item.customer.displayName}
                      {item.amountMinor !== null && ` · ${amount(item.amountMinor)}`}</p>
                    {item.reason && <p className="small">{reasonText(item.reason)}</p>}
                    <div className="split small muted">
                      <time dateTime={item.updatedAt}>{date.format(new Date(item.updatedAt))}</time>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        <div className="queue-bar split">
          <p className="small muted">Page {page}</p>
          <div className="inline">
            <button className="button compact" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
            <button className="button compact" disabled={!queue || queue === "error" || !queue.hasNext || page >= 1000}
              onClick={() => changePage(page + 1)}>Next</button>
          </div>
        </div>
      </section>

      <section className="detail-pane stack" aria-label="Case detail">
        <div className="mobile-back"><button className="button" onClick={() => setMobileDetail(false)}>
          <Icon name="back" />Back to queue
        </button></div>
        {!caseId ? <div className="panel queue-message muted">Select a request to see its details.</div>
          : <ReviewDetail key={caseId} detail={detail} reload={reload} />}
      </section>
    </main>
  );
}
