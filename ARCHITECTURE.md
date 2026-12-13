# Support Operations Console Architecture

One TypeScript Next.js application serves the customer chat, reviewer workspace, and HTTP API. Prisma and PostgreSQL store synthetic customers, orders, conversations, and decisions. The deployment uses Vercel and Neon. Refunds and cancellations are simulated through database writes.

## Agent Boundary

Gemini interprets the customer's request and chooses a tool. TypeScript validates the arguments, requires the write target to match a single order reference in the current or recent customer messages, and checks ownership and eligibility against current database facts. The policy service can execute, escalate, or refuse a request. Reviewer approval satisfies the human-review requirement and runs the same eligibility checks again.

| Action | Eligible when | Execute automatically | Require approval |
| --- | --- | --- | --- |
| Cancel | Owned order is `confirmed` or `preparing`. | Unpaid, or paid with less than PKR 15,000 captured. | PKR 15,000 or more captured. |
| Refund | Owned order is paid and `canceled` or `returned`, with no prior refund. Refund the full captured payment. | Eligible refund below PKR 15,000. | Eligible refund of PKR 15,000 or more. |

Amounts use integer PKR minor units. A paid cancellation changes fulfillment and leaves the payment in place for a separate refund request. Damage and replacement requests can enter manual follow-up without an executable proposal.

## Tool Design

`POST /api/messages` requires a signed customer session and an `Idempotency-Key`. The server checks the submitted customer ID against the session and verifies ownership of any supplied conversation. It persists the turn and passes recent conversation messages, the receipt timestamp, and the store time zone into a bounded Gemini SDK loop. Zod validates tool arguments, and the dispatcher binds the verified customer identity server-side.

| Tool | Contract |
| --- | --- |
| `get_order_details` | Returns selected fields for one owned order. |
| `list_orders` | Returns up to ten recent owned orders, optionally filtered by fulfillment or store-local dates, and indicates whether more match. |
| `request_cancellation` | Looks up and locks the owned order before applying cancellation policy. |
| `request_refund` | Accepts an optional requested amount and checks it against the captured payment under the order lock. |
| `request_manual_follow_up` | Records a follow-up category for an unsupported action such as a replacement. |

Action tools load their own order facts, so a clear single-order request can go directly to the action tool. A successful action tool result closes tool execution for the turn and lets the model compose the reply. The loop allows up to three model steps and one transient retry. The recorded call count includes retry attempts.

## Failure Handling

- **Unknown, foreign, or ambiguous orders.** Missing and foreign orders receive the same customer-facing response. The server blocks writes without a single grounded order reference. For a bulk request, the agent can list matches and ask the customer to pick one.
- **Ineligible actions.** Excessive or partial refunds, prior refunds, and shipped-order cancellations are refused with stable reason codes. A refusal carries no executable proposal.
- **Retries and concurrent refunds.** The idempotency key binds retries to the same request. A stored action outcome survives a failed model reply and supports a deterministic fallback. Distinct refund requests serialize under the order lock, and a database uniqueness constraint permits one refund per order.
- **Concurrent or stale review.** The server locks the support request and escalation, checks the submitted version, and takes the order lock when approving. The action and review decision commit together. A stale reviewer receives HTTP 409 with the authoritative escalation. If eligibility or the saved terms changed before execution, the approval attempt records a blocked outcome.

## Traceability and Reviewer Workflow

The home page opens on reviewer sign-in. The queue starts with pending refunds and cancellations and has separate views for completed work, system refusals and blocks, and reviewer rejections. Case details show the original message, the proposal, evidence captured at escalation, current order facts, and the reviewer decision. The policy page explains linked reason codes. The diagnostic trace shows model attempts, token counts, and stored tool arguments and results. When enabled, the separate demo customer portal asks the visitor to choose a profile and restores that customer's saved chat on refresh.

## Build vs. Buy

| Area | Assessment | Production |
| --- | --- | --- |
| Queues | Bounded agent loop in the HTTP request. Postgres-backed review queue. | Managed queue and transactional outbox for durable jobs. Payment-provider idempotency and reconciliation. |
| Agent framework | Gemini SDK and a TypeScript tool dispatcher. | Consider orchestration if provider portability or durable workflows justify it. |
| Observability and logging | Postgres stores decision evidence, timings, model attempts, and token counts. The API logs unexpected error types. | Correlated application logs, OpenTelemetry traces and metrics, and centralized alerting. |
| Infrastructure | Vercel, Neon Postgres, and synthetic demo data. | Managed compute and Postgres sized for availability, recovery, and retention. |

## Design Decisions

1. **Direct tool selection.** A separate intent classifier would add a model round trip and could route away from a useful tool. The small tool set lets Gemini select directly and load order data on demand.
2. **Shared policy service.** Prompt-only checks or separate reviewer rules could make automatic execution and approval disagree. Both paths use the same eligibility rules against current database facts.
3. **Database-enforced concurrency.** UI locks and in-process mutexes cannot coordinate independent app instances. Row locks and the unique refund constraint protect both reviewer decisions and independent requests.
