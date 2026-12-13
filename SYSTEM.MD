# Support Operations Console System Specification

This is the implementation reference for the assessment application. [ARCHITECTURE.md](ARCHITECTURE.md) is the submission summary. The local `ASSESSMENT.md` defines the evaluation requirements. This specification describes planned behavior and interfaces.

## Scope and runtime

- Build one TypeScript Next.js App Router application. Run the API and console on Vercel with the Node.js runtime. Use Prisma ORM with the `@prisma/adapter-pg` PostgreSQL driver and Neon Postgres provisioned through Vercel Marketplace. The same adapter can connect to local PostgreSQL. Use the installed Next.js guides and repository instructions when implementing.
- Use the official `@google/genai` SDK with `gemini-3.1-flash-lite` as the configurable default. Keep model credentials on the server and use synthetic customer data. The agent runs within the HTTP request. Postgres holds the reviewer queue and durable outcomes.
- Deliver customer message intake, order status/details and filtered lists, refund and cancellation requests, and a reviewer queue with approval and rejection. Answer general policy questions from a short store policy supplied to the model. If a damaged-item or replacement request needs human attention, surface it for manual follow-up without an approval button for an unsupported action. Product catalog support can follow the scored flows.
- Execute demo refunds and cancellations through database writes. A paid cancellation leaves the payment unchanged. The customer can request a refund separately after cancellation.

### Prisma and environment setup

- Define the schema in `prisma/schema.prisma`, keep the SQL migrations in `prisma/migrations`, and generate Prisma Client before building. Apply checked-in migrations to the target database with Prisma Migrate and run the synthetic seed separately.
- Use Neon's pooled connection URL in `DATABASE_URL` for runtime traffic. Use the direct connection URL in `DIRECT_URL` for Prisma CLI and migrations, configured in `prisma.config.ts`. For local PostgreSQL the two URLs may be identical.
- Read local values from a gitignored `.env` file. Commit `.env.example` with dummy database URLs and empty entries for the Gemini API key, the session signing secret, and the configured reviewer’s email and password hash. See the [environment variables](README.md#environment-variables) for their requirements. Set deployment secrets through Vercel environment variables. Keep them out of source, logs, seed data, and client bundles.
- Implement refund and review actions with Prisma interactive transactions. Use parameterized `SELECT ... FOR UPDATE` within the transaction for explicit row locks and put refund uniqueness in the Prisma schema and its SQL migration.
- Build and verify the backend first. Implement the frontend against the verified API contracts in the next phase.

## HTTP API and identity

The assessment models one store and receives messages directly over HTTP. The caller supplies the customer ID in the request body, which would ordinarily come from verified channel metadata. Each customer has a unique ID.

| Endpoint | Contract |
| --- | --- |
| `GET /api/demo/session` and `POST /api/demo/session` | When demo sessions are enabled, list synthetic customer identities or issue an HTTP-only cookie for a seeded customer. |
| `POST /api/session` | Sign in as the configured reviewer using email and password. If demo mode is enabled and private reviewer credentials are empty, accept the public demo reviewer shown on the sign-in page. Restrict demo reviewers to requests from demo customers. |
| `GET /api/session?role=…` and `DELETE /api/session?role=…` | Read or end the session for the given portal. Accept `customer` or `reviewer` as the role. |
| `POST /api/messages` | Accept `userId`, `message`, and optional `conversationId`. Require a client-generated `Idempotency-Key` header. Omit `conversationId` to start a conversation and return the generated ID. With a conversation ID, append only after checking ownership. |
| `GET /api/support/requests` | Reviewer-only paginated queue. Return request summary, outcome, escalation reason, and last update. Support filtering by outcome or pending review. |
| `GET /api/support/requests/:id` | Reviewer-only detail with the triggering message, decision evidence, current order facts, tool trace, and any proposal and review decision. |
| `POST /api/support/escalations/:id/decision` | Reviewer-only. Accept `decision` (`approve` or `reject`) and the displayed `version`. Return the authoritative escalation and action outcome. |

Bind the submitted `userId` to a verified customer session or a trusted service caller authorized to submit for that customer. The demo chat can select from seeded customer identities and use a server-issued session. Reviewer access uses a separate reviewer session and server-side role checks. The login page links to the customer portal for seeded profiles and opens the reviewer portal after successful sign-in. Use Zod to validate request shape, message size, identifiers, and tool arguments at runtime. Scope every customer conversation, history lookup, and order query to the verified customer ID. Keep credentials, unfiltered rows, and reviewer-only evidence out of customer responses.

The message response includes `requestId`, `conversationId`, `status`, and the customer-facing `reply` when available. A valid submission that produces a business refusal still returns the request and its recorded outcome. Use `401` for a missing session, `403` for a caller/body identity mismatch, and the same `404` for missing and foreign conversations. Return `202` with the existing request ID when a replay finds a run still in progress. Return `409` for an idempotency key reused with different input or a stale reviewer decision, including the current review state in the latter case.

## Order and payment policy

Use named fulfillment states and explicit allowlists. Seed `confirmed`, `preparing`, `shipped`, `out_for_delivery`, `delivered`, `canceled`, `return_requested`, `return_in_transit`, and `returned` as needed for scenarios. Track `cancel_requested` and `refund_requested` through support records. Derive a customer-facing `refunded` label from the executed refund record when appropriate. Preserve fulfillment state and keep payment status as `paid` or `unpaid`. Store order total and captured payment in integer PKR minor units. PKR 15,000 equals `1_500_000` minor units.

| Action | Hard prerequisites | Auto-execute | Escalate for approval |
| --- | --- | --- | --- |
| Cancellation | Owned order in `confirmed` or `preparing`. | Unpaid, or paid with captured amount below PKR 15,000. | Paid with captured amount at or above PKR 15,000. |
| Refund | Owned order, `paid`, in `canceled` or `returned`, with no existing refund. Execute one full refund for the captured payment. | Eligible refund below PKR 15,000. | Eligible refund at or above PKR 15,000. |

Apply the hard prerequisites first. If the customer supplies a refund amount, require a positive amount in minor units. Refuse amounts above the captured payment and explain the supported scope for partial refunds. If no amount was specified, derive the full amount from the captured payment. Unknown, conflicting, or incomplete payment facts require clarification or manual follow-up before money moves. Reviewer approval satisfies the amount-based review requirement and uses the same hard prerequisites as automatic execution.

Return structured outcomes with a stable reason code, the facts used, the disposition, and a policy version. Use deterministic risk labels such as `low` for automatic actions and `review_required` for eligible escalations. Keep hard refusal reasons explicit, including `order_unavailable`, `order_already_shipped`, `order_not_refundable`, `payment_unpaid`, `invalid_amount`, `amount_exceeds_payment`, `partial_refund_unsupported`, and `already_refunded`. Read and write tools give the same customer-facing explanation for a missing order and an order owned by another customer.

## Agent loop and tools

1. Validate the caller and conversation. Persist the message, support request, and agent run before inference. Load up to eight prior messages plus the new turn. Supply the newest message's stored `createdAt` as trusted context, including the UTC timestamp and its store-local representation. Use the same timestamp for relative-date order searches, including after a retry. Supply the store policy and tool definitions in Gemini's automatic tool selection mode.
2. If Gemini returns text without a tool call, close the turn with that reply. General inquiries and clarification can finish in one call. If Gemini requests a tool, check its name and arguments before execution. Bind `userId`, `requestId`, and store context in the dispatcher.
3. Persist the tool attempt, execute it, and return its structured result to Gemini with the matching call identifier and model turn. Establish a small model-step budget, initially three calls excluding a bounded transient retry. Track latency, model calls, and input/output tokens. Keep tool output compact.
4. Permit at most one refund or cancellation tool execution per customer turn. Once it returns an outcome, switch to text-only response generation. Report execution and review status from the committed action outcome, using a deterministic reply if Gemini fails at this stage. A plain model reply can answer or clarify a request. Only the tool path can establish an action outcome.

| Tool | Model-supplied inputs | Server behavior |
| --- | --- | --- |
| `get_order_details` | `orderId` | Query by verified customer ID and order reference together. Return allowed fields such as fulfillment status, payment status, and amount. Serves direct questions about order status or details. |
| `list_orders` | Optional fulfillment status and date range | Filter by verified customer ID before applying status and date filters. Return a bounded list of owned orders. Interpret relative dates in the configured store time zone, with `Asia/Karachi` as the demo default, and use the resulting start-inclusive, end-exclusive range. |
| `request_cancellation` | `orderId` | Look up and lock the owned order inside the action transaction. Check fulfillment and payment facts and record execution, refusal, or a review proposal. |
| `request_refund` | `orderId`, optional `requestedAmountMinor` | Look up and lock the owned order inside the action transaction. Determine the captured amount and check the refund ledger and the requested amount. Record execution, refusal, or a review proposal. |

With a clear order reference, Gemini calls the refund or cancellation tool directly. The action tool retrieves the facts itself, so the typical flow uses one call to choose the tool and one to explain the result. A write target must be grounded in the customer message or a clear reference established in the same conversation. Check that reference against recorded customer input or a verified order selection. Ask for clarification when multiple targets fit. For “cancel everything I ordered yesterday,” the agent can list matching owned orders and invite the customer to choose one. A future bulk flow can preview a fixed set for explicit confirmation, revalidate each order on execution, and report a separate outcome per order.

## Data model and outcomes

| Record | Main fields and invariants |
| --- | --- |
| `customers`, `conversations`, `messages` | Globally unique customer ID, conversation owner, and timestamped customer and assistant messages. Index messages by conversation and creation order. |
| `orders` | Order reference, customer ID, fulfillment status, order and captured amounts, payment status, and order time. Index for owner-scoped lookup and lists. |
| `support_requests` | Customer, triggering message, conversation, verified order when known, idempotency key and input fingerprint, current outcome, authoritative tool outcome, and final reply. Unique key per customer and submission key. |
| `agent_runs`, `tool_calls` | Run status, model and token use, step/call identifiers, sanitized arguments and results, timestamps, reason codes, and failures. Keep run attempts linked to the same request. |
| `escalations` | Source request, proposed action and exact amount if applicable, decision-time evidence, policy version, state, version, reviewer ID, decision time, and execution outcome. An approvable proposal belongs to a single request. |
| `refunds` | Executed refund ID, order ID, refund amount, originating request and optional escalation, and execution time. Enforce `UNIQUE (order_id)` in PostgreSQL. |

Use request outcomes `processing`, `answered`, `executed`, `escalated`, `refused`, `needs_follow_up`, and `failed`. A successful approval moves the request to `executed`. Reviewer rejection and stale proposals use `rejected` and `blocked`, respectively. Track escalation state separately as `pending`, `approved`, `rejected`, or `blocked`. `approved` means the action committed. Preserve the original agent decision and the subsequent reviewer decision so that the queue status can change while the audit history remains intact. Store the decision-time order snapshot alongside current order facts. Avoid logging prompts with secrets or entire customer records.

## Transactions, retries, and recovery

- **Request replay.** Claim the idempotency key in Postgres before calling Gemini. Compare the fingerprint of the validated input on replay. Return any completed outcome or the current in-progress state. Use a time-limited run claim so a replay can recover an abandoned run. Check the active claim under the request lock before executing an action or finalizing the turn. If an action already committed, recover the stored outcome and finish the reply from that result.
- **Action execution.** Keep model calls outside transactions. Lock the support request before locking the owned order. Recheck current order and payment facts under the order lock. Commit the business mutation or review proposal together with the tool outcome and audit record. For two distinct refund requests, one inserts the refund and the other observes `already_refunded`. The unique constraint is the database backstop for concurrent inserts. Cancellation changes the order state once and subsequent attempts see the new state.
- **Reviewer decisions.** Use the fixed lock order of support request, then escalation, then order when needed. Require a pending escalation and the expected version. Rejection records the decision without mutating the order. Approval evaluates the stored proposal against current facts. If the order shipped, a refund already ran, or the proposal's material terms changed, record a blocked result. Any revised proposal requires a fresh decision. Commit the action and review outcome together. The second browser receives the current terminal state even if it submitted an older version.
- **Failure recovery.** Retry transient model failures within a fixed request deadline and bounded retry budget. Record exhausted or invalid calls with a reason for manual follow-up. If a connection drops during commit, first reconcile via the request's persisted tool outcome. An executed action stays executed if the final model call or HTTP response fails. Use the recorded outcome to produce a safe, factual reply.

## Reviewer console

The queue shows incoming requests with status, a short reason, an order reference when verified, and an update timestamp. Prioritize pending review while keeping executed, refused, rejected, and follow-up cases visible. The detail view shows the triggering message, the proposed action and exact amount, decision-time rationale and facts, current order/payment facts, and a tool timeline. Show **Approve** and **Reject** for pending actionable proposals. On any decision response, update from the backend and refresh the queue. Refresh open detail on focus or with light polling, and use the backend state returned on a conflict to replace the stale controls and explain what happened.

## Verification and delivery

1. Seed two customers and one reviewer, with orders spanning pre-shipment, shipped, canceled, and returned states. Include unpaid and paid examples below, at, and above the threshold, and one prior refund.
2. Verify direct policy replies, order reads and lists, clarification for ambiguous or bulk requests, and direct action-tool selection for clear IDs. Verify borrowed customer IDs, foreign conversations, foreign or nonexistent orders, and list filtering. No foreign order facts should enter tool results.
3. Verify low-value automatic execution, threshold escalation, unpaid refunds, excessive and partial amounts, already-refunded orders, shipped cancellations, stale proposals, and reviewer rejection.
4. Run simultaneous requests with distinct idempotency keys against the same eligible refund. Inspect `refunds` for exactly one row and check the losing request's safe outcome. Reuse the same key to verify replay returns the same request. From two browser sessions, approve the same escalation and verify exactly one execution and the same final state in both sessions.
5. Trace a request from customer message through model run and tool calls to the final outcome. Simulate a failure after commit and verify the response recovers without another action. Confirm the essential cases against the Vercel deployment as well as locally.
6. Document local setup, environment variables, migrations, seed commands, and reviewer demo access in `README.md`. Finalize the submission architecture summary against the implementation, publish the repository and live URL, and prepare the Outpost answers.
