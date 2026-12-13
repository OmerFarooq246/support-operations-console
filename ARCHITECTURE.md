# Support Operations Console Architecture

This document describes the proposed assessment implementation. A single TypeScript Next.js application on Vercel will serve the customer message API and the support console. Neon Postgres, provisioned through Vercel Marketplace, will hold seeded customers, orders, and support records. Refunds and cancellations will execute as database changes against demo data.

## Agent Boundary

The agent can look up a customer's own orders and request a refund or cancellation. A shared TypeScript service evaluates policy from current database facts and decides whether to execute, escalate, or refuse. Reviewer approval satisfies the human-review requirement for an eligible action. The same service rechecks all hard prerequisites at approval time.

| Action | Eligible when | Execute automatically | Require approval |
| --- | --- | --- | --- |
| Cancel | The customer owns the order and its status is `confirmed` or `preparing`. | Unpaid, or paid below PKR 15,000. | Paid PKR 15,000 or more. |
| Refund | The customer owns the order, it is paid and `canceled` or `returned`, and there is no prior refund. The refund must be for the full captured payment. | Refund below PKR 15,000. | Refund of PKR 15,000 or more. |

Use integer minor units for amounts. Check any amount the customer states against the captured payment. Refuse excessive or invalid amounts and explain the supported scope for partial refunds. Refuse cancellations once an order has shipped and refunds on unpaid or already-refunded orders. A paid cancellation changes fulfillment state and leaves the payment eligible for a separate refund request. Store `paid` or `unpaid` separately from fulfillment, keep pending requests in support records, and use the `refunds` table as the record of executed refunds. Requests that need manual follow-up without an eligible action can enter the queue without an approvable proposal.

## Tool Design

`POST /api/messages` accepts `userId`, `message`, an optional `conversationId`, and a client-generated idempotency key. The assessment models one store and receives messages directly over HTTP. The API body supplies the customer ID that would normally come from verified channel metadata. Validate it against the caller's authenticated identity, using an optional seeded customer session in the chat portal and API tests. The app opens on reviewer sign-in, and reviewer actions require a reviewer session.

The route handler persists the message and starts an agent run with recent messages from the same authorized conversation. It supplies the newest message's server-recorded timestamp and the store time zone to Gemini. A bounded loop using `@google/genai` and `gemini-3.1-flash-lite` lets Gemini answer directly or choose a tool. Zod validates API inputs and tool arguments. The tool dispatcher supplies the verified `userId` as server-side context. After a tool call, the loop returns its structured result to Gemini. It ends on a reply or a step limit. After a refund or cancellation call returns an outcome, the turn moves to response generation only.

| Tool | Contract |
| --- | --- |
| `get_order_details` | Looks up status or details for an order reference. The query matches both the order reference and the verified customer ID before returning any data. |
| `list_orders` | Returns a bounded list of the verified customer's orders filtered by status or date. Relative dates use the store's time zone. |
| `request_cancellation` | Accepts an order reference, looks up the owned order inside the transaction, and applies cancellation policy. |
| `request_refund` | Accepts an order reference and an amount when explicitly requested. It loads the owned order and captured payment inside the transaction and applies refund policy. |

A refund or cancellation with a clear order reference goes straight to its action tool and typically takes two model calls including the reply. General questions covered by the supplied store policy can take one. The backend checks that write targets come from the customer's current message or a clear reference in the same conversation. For a request to change several orders, the agent can list the matches and ask the customer to choose one. A future bulk flow could preview a fixed set of orders for confirmation and report a separate outcome for each.

## Failure Handling

- **Unknown or foreign order.** An invented reference and an order owned by another customer produce the same customer-facing result. The ownership filter applies to status, details, lists, refunds, and cancellations. An ambiguous reference prompts clarification before a write.
- **Invalid action.** The service records a stable reason code, such as `amount_exceeds_payment`, `already_refunded`, or `order_already_shipped`. A refusal has no executable proposal.
- **Transient failure.** Retry transient model errors within the run's deadline. If the run cannot complete, record the failure for follow-up. If the action committed and response generation fails, render a deterministic reply from the stored outcome. After an uncertain commit, check the stored outcome before retrying the write. A replay of the same submission resolves to the existing request.
- **Concurrent refunds.** Lock the order row, recheck eligibility, and write the refund and action outcome in the same transaction. A `UNIQUE (order_id)` constraint on `refunds` guarantees one refund per order across independent requests. The losing request receives an `already_refunded` outcome.
- **Concurrent or stale approval.** Lock the escalation, verify it is pending, then lock the order and recheck eligibility. Commit the action and review decision together. Rejection locks the same escalation row. A second reviewer receives the current state. If eligibility or the proposal changes, surface the change and require a fresh decision for any revised proposal.

## Traceability and Reviewer Workflow

Persist customer messages, support requests, agent runs, tool calls, final outcomes, and review decisions. Record sanitized tool arguments and results, evaluated order and payment facts, policy version, risk level, reason code, and the proposed action where applicable. Store the reviewer identity and decision with the execution outcome. The review queue shows request status and escalation reason. The detail view shows the request, decision-time evidence, current order facts, and the exact proposal. Approve and reject return the current backend state so a stale browser updates after another reviewer acts.

Verify with seeded data that another customer's orders stay hidden in reads and lists, two simultaneous refund requests produce one refund row, and two browser sessions approving the same escalation receive the same final outcome. Repeat the critical cases on the deployed app.

## Build vs. Buy

| Area | Assessment | Production |
| --- | --- | --- |
| Queues | Run the bounded agent loop in the request and store the reviewer queue in Postgres. | Use a managed queue and a transactional outbox for work that must survive request timeouts or call external systems. Use provider idempotency and reconciliation for payments. |
| Agent framework | Use the Gemini SDK directly with a TypeScript dispatcher. | Consider an orchestration framework if provider portability or durable multi-step workflows become requirements. |
| Observability and logging | Store decision evidence in Postgres and emit structured application logs with request and run IDs. Record model latency and token usage. | Export traces and metrics through OpenTelemetry and use centralized logging and alerts. |
| Infrastructure | Use Vercel and Neon with seeded synthetic data. | Keep managed compute and Postgres. Choose plans and regions according to availability, recovery, and data requirements. |

## Design Decisions

1. **Direct tool selection.** An intent classifier followed by tool selection would add a model round trip and could route away from a useful tool. The small tool set fits a single selection step, with account and order data loaded only as needed.
2. **One policy service for both execution paths.** Prompt instructions or separate reviewer rules could allow the two paths to disagree. A shared service applies the same hard checks, and an actual reviewer decision enables the approval path.
3. **Postgres transactions for concurrency.** Disabling buttons or locking in one app instance cannot coordinate independent requests across Vercel instances. Postgres row locks coordinate updates and the refund constraint enforces uniqueness at the database boundary.
