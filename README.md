# Support Operations Console

Next.js backend for an e-commerce support agent and reviewer console. The backend phase exposes the API. The frontend will use the same endpoints.

## Local backend setup

Use Node.js 22, pnpm, and an empty PostgreSQL database (local or Neon).

1. Run `pnpm install`.
2. Copy `.env.example` to `.env`. Replace the dummy `DATABASE_URL` and `DIRECT_URL` with your local PostgreSQL URL, or with the pooled and direct URLs from Neon respectively. Set `GEMINI_API_KEY` and [generate the two session secrets](#generate-local-secrets). Enable demo sessions with `ENABLE_DEMO_SESSIONS=true` only for synthetic data.
3. Run `pnpm db:generate`, `pnpm db:migrate`, and `pnpm db:seed`.
4. Run `pnpm dev`.

Keep `.env` local. Set the same server variables in the Vercel project settings. Run the seed only against a demo database.

### Generate local secrets

Generate two independent values and paste the resulting lines into `.env`, replacing the empty entries.

```sh
printf 'SESSION_SECRET=%s\nDEMO_REVIEWER_SECRET=%s\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)"
```

`SESSION_SECRET` signs session cookies and stays on the server. `DEMO_REVIEWER_SECRET` is the value a reviewer sends as `accessSecret` when starting a demo reviewer session.

## Database diagram

Open the [SVG](docs/schema.svg) to zoom in or use the [PNG](docs/schema.png). The diagram shows table and column names, Prisma types, primary keys (`PK`), foreign keys (`FK`), and unique keys (`UQ`). A `?` marks a nullable column. On a connector, a circle means optional, a bar means one, and a fork means many.

Install [Graphviz](https://graphviz.org/download/) so `dot` is on your `PATH`, then run `pnpm db:erd` to regenerate both images. It reads Prisma schema metadata and runs without a database connection.

## Backend API

Send JSON to `POST /api/demo/session` with `{"role":"customer","userId":"demo-customer-1"}` and retain the returned cookie. `GET /api/demo/session` lists the seeded customer identities. A separate reviewer session accepts `{"role":"reviewer","accessSecret":"<your configured secret>"}`. Keep the reviewer secret out of customer clients and public documentation.

With the customer cookie, send `POST /api/messages` with the `Idempotency-Key` header and a body such as `{"userId":"demo-customer-1","message":"Refund order 1043"}`. Use a new key for each message and replay the same key and body to recover an existing request. Pass the returned `conversationId` for follow-up turns. Each replay must use the original body, even if the first response generated the conversation ID.

With a reviewer cookie:

- `GET /api/support/requests?status=escalated` lists pending reviews.
- `GET /api/support/requests/:id` shows the request, current order, proposal, and trace.
- `POST /api/support/escalations/:id/decision` accepts `{"decision":"approve","version":1}` or `{"decision":"reject","version":1}`. Use the version from the escalation detail. A stale reviewer receives `409` with the current escalation.

Seeded orders for `demo-customer-1` include `1041` (unpaid cancellation), `1043` (eligible refund), `1044` (shipped), `1045` (review required at the threshold), and `1048` (already refunded). Order `2041` belongs to `demo-customer-2`. Re-running the seed preserves changes made by the API.

## Checks and deployment

Run `pnpm check` to generate Prisma Client, lint, typecheck, and run the unit tests. To rerun just the unit tests after Prisma Client has been generated, use `pnpm test`.

For the backend integration suite, set `TEST_DATABASE_URL` in `.env` to a dedicated PostgreSQL database. Migrate and seed that database before running the suite. If you export the test URL in your shell, these commands override the regular database URLs for setup:

```sh
DATABASE_URL="${TEST_DATABASE_URL:?Set TEST_DATABASE_URL}" DIRECT_URL="$TEST_DATABASE_URL" pnpm db:migrate
DATABASE_URL="${TEST_DATABASE_URL:?Set TEST_DATABASE_URL}" pnpm db:seed
pnpm test:backend
```

The suite uses demo sessions, so set `ENABLE_DEMO_SESSIONS=true`, `SESSION_SECRET`, and `DEMO_REVIEWER_SECRET`. It creates test records and uses simulated Gemini calls, so it runs without a Gemini API key.

GitHub Actions runs the checks, PostgreSQL integration suite, and a production build on pull requests and pushes to `main`. Once the repository is connected in Vercel, branch pushes receive preview deployments and updates to the configured production branch trigger production deployments. Apply schema changes to the target Neon database with `pnpm db:migrate` using that environment's direct URL. The Vercel build generates Prisma Client.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch and review workflow, [SYSTEM.MD](SYSTEM.MD) for the implementation specification, and [ARCHITECTURE.md](ARCHITECTURE.md) for the assessment architecture.
