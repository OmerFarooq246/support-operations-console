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

  return <>
    <header className="detail-header">
      <div><p className="meta-label">Request details</p><h2>{action ? label(action) : "Support request"}{order && <span className="detail-order"> #{order.id}</span>}</h2></div>
      <Badge status={item.status} escalation={escalation} showOrigin />
    </header>
    <div className="detail-body">
      <section aria-labelledby="customer-request">
        <h3 id="customer-request">Customer message</h3>
        <blockquote>{item.message.text}</blockquote>
        <p className="muted small">{item.customer.displayName} · <Timestamp value={item.message.createdAt} /></p>
      </section>
      {escalation && (
        <section className="proposal" aria-labelledby="proposed-action">
          <div className="proposal-heading">
            <div><h3 id="proposed-action">Proposed action</h3><p className="proposal-title">{label(escalation.action)}{order && ` for #${order.id}`}</p></div>
            {amount != null && <strong className="amount">{money(amount)}</strong>}
          </div>
          {escalation.action === "cancellation" && <p className="muted">Cancels fulfillment. Any payment stays unchanged.</p>}
          {decide && <div className="button-row">
            <button className="button primary" onClick={() => decide("approve")}>Approve {escalation.action}</button>
            <button className="button secondary" onClick={() => decide("reject")}>Reject proposal</button>
          </div>}
          {feedback && <Notice error={feedback.error}>{feedback.text}</Notice>}
          {escalation.reviewedAt && <p className="review-record">
            {label(escalation.status)} · <Timestamp value={escalation.reviewedAt} />
            {escalation.outcome && <><br />{rationale(escalation.outcome.reason)}</>}
          </p>}
        </section>
      )}
      <section aria-labelledby="decision-evidence">
        <h3 id="decision-evidence">Agent decision &amp; rationale</h3>
        <p>{rationale(evidence?.reason ?? item.reason) ?? "No policy decision was recorded for this request."}</p>
        {evidence && <p className="muted small">{label(evidence.status)} · Risk: {label(evidence.risk)} · Policy {evidence.policyVersion}</p>}
      </section>
      {order && <section aria-labelledby="order-evidence">
        <h3 id="order-evidence">Latest order details</h3>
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
      {item.reply && <section aria-labelledby="customer-reply"><h3 id="customer-reply">Customer reply</h3><p className="message-copy">{item.reply}</p></section>}
      <section aria-labelledby="tool-activity">
        <h3 id="tool-activity">Agent activity</h3>
        {!item.runs.length && <p className="muted">No agent runs were recorded for this request.</p>}
        <ul className="trace">
          {item.runs.map((run) => <li key={run.id} className="trace-run">
            <div className="trace-summary"><strong>{run.model}</strong><span>{label(run.status)} · {run.calls} model {run.calls === 1 ? "call" : "calls"}</span></div>
            <p className="muted small"><Timestamp value={run.createdAt} /> · {run.inputTokens} input / {run.outputTokens} output tokens</p>
            {run.errorCode && <p className="small">{label(run.errorCode)}</p>}
            {run.toolCalls.map((tool) => <details key={tool.id} className="tool-call">
              <summary><span>{label(tool.name)}</span><span>Step {tool.step}{tool.errorCode && ` · ${label(tool.errorCode)}`}</span></summary>
              <div><p className="meta-label">Arguments</p><pre>{JSON.stringify(tool.args, null, 2)}</pre><p className="meta-label">Result</p><pre>{JSON.stringify(tool.result, null, 2)}</pre></div>
            </details>)}
          </li>)}
        </ul>
      </section>
    </div>
  </>;
}

function Fact({ title, value }: { title: string; value: React.ReactNode }) {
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
