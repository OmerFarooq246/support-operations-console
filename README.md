# Support Operations Console

Next.js app for an ecommerce support agent and reviewer console. Refunds and cancellations update synthetic orders in PostgreSQL.

## Reviewer walkthrough

See the reviewer dashboard in action in the [Loom walkthrough](https://www.loom.com/share/a4ca88de7c774bf6930c3ece2745b954).

Open the [live demo](https://support-operations-console-tan.vercel.app/) and select **Use demo credentials**, then sign in. The demo reviewer can see only synthetic customer requests.

1. Open **Pending review** and use **Refunds** or **Cancellations** to narrow the queue.
2. Select a case and review the proposed action and order facts. Expand **Policy evidence** to see the escalation snapshot, follow the reason code to the policy reference, and open **Agent & tool trace** to inspect the model and tool trace.
3. Approve or reject a pending case. Use **Completed**, **System refusals & blocks**, or **Reviewer rejections** to see the resulting state and compare it with other cases.

To try the customer side, select **Use the customer chat portal** on the sign-in page and choose a demo customer. Their saved chat appears after selection and remains visible on refresh. The [demo scenarios](#live-customer-chat-demo) below include orders that can create a fresh escalation.

## Run locally

Use Node.js 22, pnpm, and an empty PostgreSQL database (local or Neon).

1. Run `pnpm install`.
2. Copy `.env.example` to `.env`. Replace the dummy `DATABASE_URL` and `DIRECT_URL` with your local PostgreSQL URL, or with the pooled and direct URLs from Neon respectively. Set `GEMINI_API_KEY` and [generate the session secret](#environment-variables). Set `ENABLE_DEMO_SESSIONS=true` to enable the public reviewer for synthetic data, or configure a private reviewer. Set `ENABLE_DEMO_CUSTOMER_SESSIONS=true` to use the customer portal.
3. Run `pnpm db:generate`, `pnpm db:migrate`, and `pnpm db:seed`.
4. Run `pnpm dev` and open [reviewer sign-in](http://localhost:3000). In demo mode, use the credentials displayed below the sign-in form.

Keep `.env` local. Set the same server variables in the Vercel project settings. Run the seed only against a demo database.

### Environment variables

Set `SESSION_SECRET` to a private value of at least 32 characters. Generate one with `openssl rand -hex 32`.

For a private reviewer, set `REVIEWER_EMAIL` and `REVIEWER_PASSWORD_HASH`. Generate the hash by piping a password of 12 to 256 characters to `pnpm reviewer:hash` on standard input. Configuring a private reviewer disables the public credentials.

Leave `ENABLE_DEMO_CUSTOMER_SESSIONS` off in reviewer-only environments. Enable it to use the customer chat portal with seeded profiles or to test customer APIs.

## Database diagram

Open the [SVG](docs/schema.svg) to zoom in or use the [PNG](docs/schema.png). The diagram shows table and column names, Prisma types, primary keys (`PK`), foreign keys (`FK`), and unique keys (`UQ`). A `?` marks a nullable column. On a connector, a circle means optional, a bar means one, and a fork means many.

Install [Graphviz](https://graphviz.org/download/) so `dot` is on your `PATH`, then run `pnpm db:erd` to regenerate both images. It reads Prisma schema metadata and runs without a database connection.

## Backend API

Sign in as a reviewer with `POST /api/session` using `{email,password}`. A public demo reviewer can read and decide requests associated with synthetic customers. With customer testing enabled, `POST /api/demo/session` accepts `{"role":"customer","userId":"demo-customer-1"}` and returns a customer cookie. `GET /api/demo/session` lists the seeded identities.

With the customer cookie, send `POST /api/messages` with the `Idempotency-Key` header and a body such as `{"userId":"demo-customer-1","message":"Refund order 1043"}`. Use a new key for each message and replay the same key and body to recover an existing request. Pass the returned `conversationId` for follow-up turns. Each replay must use the original body, even if the first response generated the conversation ID.

With a reviewer cookie:

- `GET /api/support/requests?view=pending&action=refund` lists pending refunds. Omit `action` for all pending reviews. The response includes pending refund and cancellation counts.
- `GET /api/support/requests/:id` shows the request, current order, proposal, and trace.
- `POST /api/support/escalations/:id/decision` accepts `{"decision":"approve","version":1}` or `{"decision":"reject","version":1}`. Use the version from the escalation detail. A stale reviewer receives `409` with the current escalation.

Seeded orders for `demo-customer-1` include `1041` (unpaid cancellation), `1043` (eligible refund), `1044` (shipped), `1045` (review required at the threshold), and `1048` (already refunded). Order `2041` belongs to `demo-customer-2`. Re-running the seed preserves changes made by the API.

### Live customer chat demo

The base seed adds five orders per demo customer for live chat without creating support requests for those orders. In the customer portal, ask “List my recent orders with their order numbers and statuses.” For example, select Demo Customer One and ask “Please cancel order #1102.” The request appears in **Pending review** under **Cancellations**.

| Customer | Immediate cancellation | Cancellation requiring review | Other fulfillment examples |
| --- | --- | --- | --- |
| Demo Customer One | #1101 | #1102 (PKR 17,500 captured) | #1103 shipped, #1104 delivered, #1105 returned |
| Demo Customer Two | #2101 | #2102 (PKR 21,000 captured) | #2103 out for delivery, #2104 delivered, #2105 returned |

### Reviewer demo

Run `pnpm db:seed:reviewer-demo` on the demo database after the base seed. It uses the configured Gemini key to submit synthetic customer requests through the support agent and stores the resulting tool calls and policy decisions.

The reviewer workspace opens to **Pending review**. Approve the PKR 15,000 refund for **#9101** or reject the cancellation for **#9102**. Orders **#9103** and **#9104** are additional pending cases. **Completed** includes the approved cancellation for **#9105**, **Reviewer rejections** includes **#9106**, and **System refusals & blocks** includes **#9107** and **#9108**. Running the command again preserves the outcomes of cases already reviewed.

## Checks and deployment

Run `pnpm check` to generate Prisma Client, lint, typecheck, and run the unit tests. To rerun just the unit tests after Prisma Client has been generated, use `pnpm test`.

For the backend integration suite, set `TEST_DATABASE_URL` in `.env` to a dedicated PostgreSQL database. Migrate and seed that database before running the suite. If you export the test URL in your shell, these commands override the regular database URLs for setup:

```sh
DATABASE_URL="${TEST_DATABASE_URL:?Set TEST_DATABASE_URL}" DIRECT_URL="$TEST_DATABASE_URL" pnpm db:migrate
DATABASE_URL="${TEST_DATABASE_URL:?Set TEST_DATABASE_URL}" pnpm db:seed
pnpm test:backend
```

The suite uses demo sessions, so set `ENABLE_DEMO_SESSIONS=true`, `ENABLE_DEMO_CUSTOMER_SESSIONS=true`, and `SESSION_SECRET`. It creates test records and uses simulated Gemini calls, so it runs without a Gemini API key. Use a PostgreSQL session time zone of UTC to match CI. The relative-date assertion has failed with an Asia/Karachi database session, independently of the app’s `STORE_TIME_ZONE`, which still controls the store-local date interpretation.

GitHub Actions runs the checks, PostgreSQL integration suite, and a production build on pull requests and pushes to `main`.

For a public assessment demo, configure Vercel’s server environment variables and use a dedicated synthetic Neon database. Apply migrations with `pnpm db:migrate` using that environment’s direct URL, then run `pnpm db:seed` and `pnpm db:seed:reviewer-demo` against the demo database. The Vercel build generates Prisma Client.

After deploying, open the production URL in a signed-out browser and verify reviewer sign-in, the seeded queue, and the customer chat walkthrough. Use two independent reviewer sessions to check that the second decision sees the committed result, and confirm that a chat customer cannot retrieve another customer’s orders.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch and review workflow, [SYSTEM.MD](SYSTEM.MD) for the implementation specification, and [ARCHITECTURE.md](ARCHITECTURE.md) for the assessment architecture.
