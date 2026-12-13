import type { ReactNode } from "react";
import type { ActionOutcome } from "@/lib/server/policy";
import type { Decision, RequestDetail } from "./api";
import { Badge, label, money, Notice, rationale, Timestamp } from "./presentation";

export function ReviewDetail({ item, decide, feedback }: {
  item: RequestDetail;
  decide?: (decision: Decision) => void;
  feedback?: { text: string; error?: boolean };
}) {
  const { order, escalation } = item;
  const evidence = escalation?.snapshot ?? item.actionOutcome;
  const action = escalation?.action ?? evidence?.action;
  const amount = escalation?.amountMinor ?? evidence?.amountMinor;
  const toolCount = item.runs.reduce((count, run) => count + run.toolCalls.length, 0);

  return <div className="detail-body">
    <header className="panel detail-header">
      <div>
        <p className="meta-label">Request details</p>
        <h2>{action ? label(action) : "Support request"}{order && <span className="detail-order"> #{order.id}</span>}</h2>
      </div>
      <Badge status={item.status} escalation={escalation} showOrigin />
    </header>

    <section className="panel detail-card" aria-labelledby="customer-request">
      <h3 id="customer-request">Customer message</h3>
      <blockquote>{item.message.text}</blockquote>
      <div className="detail-metadata">
        <strong>{item.customer.displayName}</strong>
        <span>Received <Timestamp value={item.message.createdAt} /></span>
      </div>
    </section>

    <div className="detail-evidence">
      <section className="panel detail-card" aria-labelledby="decision-evidence">
        <h3 id="decision-evidence">Policy decision</h3>
        <p className="decision-reason">{rationale(evidence?.reason ?? item.reason) ?? "No policy decision was recorded for this request."}</p>
        {evidence && <dl className="fact-grid">
          <Fact title="Agent outcome" value={label(evidence.status)} />
          <Fact title="Risk" value={label(evidence.risk)} />
          <Fact title="Policy version" value={evidence.policyVersion} />
        </dl>}
      </section>

      {order && <section className="panel detail-card" aria-labelledby="order-evidence">
        <h3 id="order-evidence">Current order details</h3>
        <dl className="fact-grid">
          <Fact title="Fulfillment" value={label(order.fulfillment)} />
          <Fact title="Payment" value={label(order.payment)} />
          <Fact title="Order total" value={money(order.totalMinor)} />
          <Fact title="Captured payment" value={money(order.capturedAmountMinor)} />
          <Fact title="Refund recorded" value={order.refund ? money(order.refund.amountMinor) : "None"} />
          <Fact title="Ordered" value={<Timestamp value={order.orderedAt} />} />
        </dl>
        {evidence?.facts && <Snapshot facts={evidence.facts} />}
      </section>}
    </div>

    {escalation && (
      <section className="panel detail-card proposal" aria-labelledby="proposed-action">
        <div className="proposal-heading">
          <div>
            <h3 id="proposed-action">Proposed action</h3>
            <p className="proposal-title">{label(escalation.action)}{order && ` for order #${order.id}`}</p>
          </div>
          {amount != null && <strong className="amount">{money(amount)}</strong>}
        </div>
        {escalation.action === "cancellation" && <p className="proposal-note">Cancels fulfillment. Any payment stays unchanged.</p>}
        {decide && <div className="button-row">
          <button className="button primary" onClick={() => decide("approve")}>Approve {escalation.action}</button>
          <button className="button secondary" onClick={() => decide("reject")}>Reject proposal</button>
        </div>}
        {feedback && <Notice error={feedback.error}>{feedback.text}</Notice>}
        {escalation.reviewedAt && (
          <div className="review-record">
            <div className="detail-metadata">
              <span>Reviewed</span><Timestamp value={escalation.reviewedAt} />
            </div>
            {escalation.outcome && <p>{rationale(escalation.outcome.reason)}</p>}
          </div>
        )}
      </section>
    )}

    {item.reply && <section className="panel detail-card" aria-labelledby="customer-reply">
      <h3 id="customer-reply">Customer reply</h3>
      <p className="message-copy">{item.reply}</p>
    </section>}

    <section className="panel detail-card" aria-labelledby="tool-activity">
      <h3 id="tool-activity">Agent activity</h3>
      {item.runs.length ? (
        <details className="activity-disclosure">
          <summary>
            <span>{item.runs.length} {item.runs.length === 1 ? "run" : "runs"} · {toolCount} tool {toolCount === 1 ? "call" : "calls"}</span>
          </summary>
          <ul className="trace">
            {item.runs.map((run) => <li key={run.id} className="trace-run">
              <div className="trace-summary"><strong>{run.model}</strong><span>{label(run.status)} · {run.calls} model {run.calls === 1 ? "call" : "calls"}</span></div>
              <div className="detail-metadata"><span>Started <Timestamp value={run.createdAt} /></span><span>{run.inputTokens} input / {run.outputTokens} output tokens</span></div>
              {run.errorCode && <p className="small">{label(run.errorCode)}</p>}
              {run.toolCalls.map((tool) => <details key={tool.id} className="tool-call">
                <summary><span>{label(tool.name)}</span><span>Step {tool.step}{tool.errorCode && ` · ${label(tool.errorCode)}`}</span></summary>
                <div><p className="meta-label">Arguments</p><pre>{JSON.stringify(tool.args, null, 2)}</pre><p className="meta-label">Result</p><pre>{JSON.stringify(tool.result, null, 2)}</pre></div>
              </details>)}
            </li>)}
          </ul>
        </details>
      ) : <p className="muted">No agent runs were recorded for this request.</p>}
    </section>
  </div>;
}

function Fact({ title, value }: { title: string; value: ReactNode }) {
  return <div><dt>{title}</dt><dd>{value}</dd></div>;
}

function Snapshot({ facts }: { facts: NonNullable<ActionOutcome["facts"]> }) {
  return <details className="snapshot">
    <summary>Order facts at the time of the decision</summary>
    <dl className="fact-grid">
      <Fact title="Fulfillment" value={label(facts.fulfillment)} />
      <Fact title="Payment" value={label(facts.payment)} />
      <Fact title="Captured payment" value={money(facts.capturedAmountMinor)} />
      <Fact title="Already refunded" value={facts.refunded ? "Yes" : "No"} />
    </dl>
  </details>;
}
