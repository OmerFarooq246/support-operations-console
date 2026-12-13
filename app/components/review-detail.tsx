"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { api, jsonPost, RequestError, sessionRequired, type CaseDetail, type Escalation } from "./api";
import type { ActionOutcome } from "@/lib/server/policy";
import { requestStatuses, Status } from "./status";
import { Icon, Notice } from "./ui";

import { amount, humanize, reasonText } from "./review-format";
import { reasonReference } from "./review-policy";

const date = new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short" });

function time(value: string) {
  return <time dateTime={value}>{date.format(new Date(value))}</time>;
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="fact-grid">
      {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

function PolicyLink({ reason, children }: { reason?: string | null; children: React.ReactNode }) {
  const anchor = reason && reasonReference.has(reason) ? `#${reason}` : "";
  return (
    <Link className="policy-link" href={`/reviewer/policy${anchor}`} target="_blank" rel="noopener">
      {children}<span className="visually-hidden"> (opens in a new tab)</span>
    </Link>
  );
}

function PolicyEvidence({ outcome, heading }: { outcome: ActionOutcome; heading: string }) {
  const { facts } = outcome;
  return (
    <details className="subpanel policy-evidence">
      <summary><Icon name="chevron" size={14} className="disclosure-chevron" /><strong>{heading}</strong></summary>
      <div className="policy-evidence-body stack">
        <div className="stack tight">
          <strong>Policy decision</strong>
          <Facts items={[
            ["Policy version", outcome.policyVersion], ["Risk", humanize(outcome.risk)],
            ["Reason code", <PolicyLink key="reason" reason={outcome.reason}><code>{outcome.reason}</code></PolicyLink>],
          ]} />
        </div>
        {facts && (
          <div className="stack tight">
            <strong>Order snapshot</strong>
            <Facts items={[
              ["Order", `#${facts.orderId}`], ["Fulfillment", humanize(facts.fulfillment)],
              ["Payment", humanize(facts.payment)], ["Captured", amount(facts.capturedAmountMinor)],
              ["Already refunded", facts.refunded ? "Yes" : "No"],
            ]} />
          </div>
        )}
      </div>
    </details>
  );
}

function Diagnostics({ runs }: { runs: CaseDetail["runs"] }) {
  const totalCalls = runs.reduce((count, run) => count + run.toolCalls.length, 0);
  return (
    <details className="panel diagnostics" open>
      <summary><Icon name="chevron" size={14} className="disclosure-chevron" /><strong>Agent &amp; tool trace</strong>
        <span className="small muted">{runs.length} {runs.length === 1 ? "run" : "runs"} · {totalCalls} {totalCalls === 1 ? "tool call" : "tool calls"}</span></summary>
      <div className="diagnostic-content stack">
        {!runs.length && <p className="small muted">No agent runs recorded.</p>}
        {runs.map((run) => (
          <section className="subpanel stack tight" key={run.id}>
            <div className="split"><strong>{run.model}</strong><span className="small">{humanize(run.status)}</span></div>
            <p className="small muted">{time(run.createdAt)}{run.finishedAt && <> · Finished {time(run.finishedAt)}</>}</p>
            <p className="small">{run.calls} model calls · {run.inputTokens} input tokens · {run.outputTokens} output tokens</p>
            {run.errorCode && <p className="small error-text">Run error: {run.errorCode}</p>}
            {run.toolCalls.map((tool) => (
              <details className="tool" key={tool.id}>
                <summary><Icon name="chevron" size={14} className="disclosure-chevron" /><code>{tool.step}. {tool.name}</code><span className="small muted">
                  {tool.errorCode ?? (tool.finishedAt ? "Finished" : "In progress")}
                </span></summary>
                <div className="stack tight">
                  <p className="small muted">{time(tool.createdAt)}{tool.finishedAt && <> · Finished {time(tool.finishedAt)}</>}</p>
                  <p className="small">Arguments</p><pre>{JSON.stringify(tool.args, null, 2)}</pre>
                  {tool.result !== null && <><p className="small">Result</p><pre>{JSON.stringify(tool.result, null, 2)}</pre></>}
                </div>
              </details>
            ))}
          </section>
        ))}
      </div>
    </details>
  );
}

type Decision = "approve" | "reject";
type Confirmation = { decision: Decision; escalation: Escalation; orderId: string | undefined };
type Feedback = { tone: "success" | "error" | "warning"; message: string };

export function ReviewDetail({ detail, reload }: { detail: CaseDetail | "error" | null; reload: () => void }) {
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  function ask(next: Confirmation) {
    setConfirmation(next);
    setFeedback(null);
    dialog.current?.showModal();
  }

  async function decide() {
    if (!confirmation || busy) return;
    const { decision, escalation } = confirmation;
    setBusy(true);
    try {
      const { data } = await api<{ escalation: Escalation }>(
        `/api/support/escalations/${escalation.id}/decision`, jsonPost({ decision, version: escalation.version }),
      );
      const blocked = data.escalation.status === "blocked";
      setFeedback({
        tone: blocked ? "warning" : "success",
        message: blocked ? `Approval blocked. ${reasonText(data.escalation.outcome?.reason)}`
          : decision === "approve" ? "Request approved." : "Request rejected.",
      });
      reload();
    } catch (error) {
      if (sessionRequired(error)) window.location.replace("/?expired=1");
      else if (error instanceof RequestError && error.code === "review_state_changed") {
        setFeedback({ tone: "warning", message: "This review changed while you were viewing it. The latest case details are shown below." });
        reload();
      } else {
        setFeedback({ tone: "error", message: "Couldn’t confirm the decision. Refresh the case before trying again." });
        reload();
      }
    } finally {
      setBusy(false);
      dialog.current?.close();
    }
  }

  const item = detail === "error" ? null : detail;
  const escalation = item?.escalation;
  const order = item?.order;
  const snapshot = escalation?.snapshot;
  const facts = snapshot?.facts;
  const caseAction = escalation?.action ?? item?.actionOutcome?.action
    ?? (item?.reason === "refund_executed" ? "refund" : item?.reason === "cancellation_executed" ? "cancellation" : undefined);
  const preview = confirmation?.escalation;
  const actionLabel = preview?.action === "refund" ? "refund" : "cancellation";
  const confirmLabel = confirmation?.decision === "approve" ? `Approve ${actionLabel}` : "Reject request";

  return (
    <>
      {feedback && <Notice tone={feedback.tone}>{feedback.message}</Notice>}
      {detail === "error" && <div className="panel padded stack"><Notice tone="error">The request couldn’t be loaded.</Notice>
        <div><button className="button" onClick={reload}>Retry case</button></div></div>}
      {detail === null && <p className="panel queue-message muted" role="status"><Icon name="loading" size={15} className="spinner" />Loading case…</p>}
      {item && (
        <>
          <section className="panel padded split case-header" data-action={caseAction}>
            <div className="stack tight">
              <div className="inline"><h2>{caseAction ? humanize(caseAction) : "Support request"}{order && ` · Order #${order.id}`}</h2>
                <Status status={item.status} />
              </div>
              <p className="small muted" title={item.id}>{item.customer.displayName} · Request #{item.id.slice(0, 8).toUpperCase()}</p>
            </div>
            <div className="case-times small muted"><span>Created {time(item.createdAt)}</span><span>Updated {time(item.updatedAt)}</span></div>
          </section>
          {escalation && (
            <section className="panel padded stack case-outcome" data-tone={requestStatuses[item.status].tone}>
              <div className="split">
                <h3>{escalation.status === "pending" ? `Review ${escalation.action}` : "Reviewer decision"}</h3>
                <Status status={escalation.status} />
              </div>
              {escalation.status === "pending" ? (
                <>
                  <div className="inline">
                    <p>{reasonText(snapshot?.reason)}</p>
                    {snapshot?.reason && <PolicyLink reason={snapshot.reason}>View policy</PolicyLink>}
                  </div>
                  {facts && <Facts items={[
                    ["Fulfillment at escalation", humanize(facts.fulfillment)],
                    ["Captured payment", amount(facts.capturedAmountMinor)],
                    ...(escalation.amountMinor !== null ? [["Proposed refund", amount(escalation.amountMinor)] as [string, React.ReactNode]] : []),
                  ]} />}
                  <div className="inline">
                    <button className="button primary" disabled={busy} onClick={() => ask({
                      decision: "approve", escalation, orderId: order?.id ?? facts?.orderId,
                    })}>Approve {escalation.action}</button>
                    <button className="button danger" disabled={busy} onClick={() => ask({
                      decision: "reject", escalation, orderId: order?.id ?? facts?.orderId,
                    })}>Reject request</button>
                  </div>
                </>
              ) : (
                <div className="subpanel stack">
                  <div className="inline">
                    <p>{reasonText(escalation.outcome?.reason)}</p>
                    {escalation.outcome?.reason && <PolicyLink reason={escalation.outcome.reason}>View policy</PolicyLink>}
                  </div>
                  <Facts items={[
                    ["Decision", escalation.decision ? humanize(escalation.decision) : "—"],
                    ["Reviewer", escalation.reviewerId ?? "—"],
                    ["Reviewed", escalation.reviewedAt ? time(escalation.reviewedAt) : "—"],
                    ["Version", escalation.version],
                    ...(escalation.amountMinor !== null ? [["Proposed refund", amount(escalation.amountMinor)] as [string, React.ReactNode]] : []),
                  ]} />
                </div>
              )}
              {snapshot && <PolicyEvidence outcome={snapshot} heading="Policy evidence at escalation" />}
              {escalation.outcome?.evidence && <PolicyEvidence outcome={escalation.outcome.evidence} heading="Policy recheck at approval" />}
            </section>
          )}
          {!escalation && item.actionOutcome && (
            <section className="panel padded stack case-outcome" data-tone={requestStatuses[item.status].tone}>
              <h3>System decision</h3>
              <div className="inline"><p>{reasonText(item.actionOutcome.reason)}</p>
                <PolicyLink reason={item.actionOutcome.reason}>View policy</PolicyLink></div>
              <PolicyEvidence outcome={item.actionOutcome} heading="Policy evidence at decision" />
            </section>
          )}
          <section className={`panel padded stack ${!escalation && !item.actionOutcome ? "case-outcome" : ""}`}
            data-tone={!escalation && !item.actionOutcome ? requestStatuses[item.status].tone : undefined}>
            <h3>Conversation &amp; outcome</h3>
            <div className="conversation-grid">
              <div className="subpanel stack tight"><span className="small muted">Original customer message</span>
                <p className="message-text">{item.message.text}</p></div>
              <div className="subpanel stack tight"><span className="small muted">Latest assistant reply</span>
                <p className="message-text">{item.reply ?? "Reply pending"}</p></div>
            </div>
            {item.reason && !escalation && !item.actionOutcome && (
              <div className="request-reason inline small">
                <p><span className="muted">Request reason </span>{reasonText(item.reason)}</p>
                {reasonReference.has(item.reason) && <PolicyLink reason={item.reason}>View policy</PolicyLink>}
              </div>
            )}
          </section>
          {order && (
            <section className="panel padded stack">
              <div className="split"><h3>Current order &amp; payment</h3><strong className="teal">#{order.id}</strong></div>
              <Facts items={[
                ["Fulfillment", humanize(order.fulfillment)], ["Payment status", humanize(order.payment)],
                ["Order total", amount(order.totalMinor)], ["Captured", amount(order.capturedAmountMinor)],
                ["Recorded refund", order.refund ? amount(order.refund.amountMinor) : "None"],
                ...(order.refund ? [["Refund recorded at", time(order.refund.createdAt)] as [string, React.ReactNode]] : []),
              ]} />
            </section>
          )}
          <Diagnostics runs={item.runs} />
        </>
      )}
      <dialog ref={dialog} aria-labelledby="confirm-title" aria-describedby="confirm-description" className="decision-dialog"
        onClose={() => setConfirmation(null)} onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <div className="stack">
          <div className="split">
            <h3 id="confirm-title">{confirmLabel}?</h3>
            <button type="button" className="button icon-button" aria-label="Close dialog" disabled={busy}
              onClick={() => dialog.current?.close()}><Icon name="close" /></button>
          </div>
          <p id="confirm-description" className="muted">
            {confirmation?.decision === "approve" ? "Approve" : "Reject"} the {actionLabel}
            {confirmation?.orderId && ` for order #${confirmation.orderId}`}
            {preview?.amountMinor != null && ` (${amount(preview.amountMinor)})`}.
          </p>
          <div className="dialog-actions inline">
            <button type="button" className="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="button" className={`button ${confirmation?.decision === "approve" ? "primary" : "danger-fill"}`}
              disabled={busy} onClick={() => void decide()}>{busy ? "Saving decision…" : confirmLabel}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
