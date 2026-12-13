# Support Operations Console

A Next.js app for customer support chat and human review of refund and cancellation requests. It uses PostgreSQL with Prisma for orders and audit records, and Gemini for the support agent.

## Run locally

Use Node.js 22, pnpm 12.14.0, and a PostgreSQL database. For local PostgreSQL, create an empty database such as `support_op_console` using `createdb` or your database client. You can also use an empty Neon database.

1. Install dependencies and create a local environment file.

   ```sh
   pnpm install
   cp .env.example .env
   ```

2. Set the database URLs and credentials in `.env` using the [environment variables](#environment-variables) below. Set `ENABLE_DEMO_SESSIONS=true` to sign in with synthetic customers or a demo reviewer.
3. Apply the migrations and load the demo data.

   ```sh
   pnpm db:migrate
   pnpm db:generate
   pnpm db:seed
   ```

4. Start the app with `pnpm dev`. Open the [review queue](http://localhost:3000) or [customer chat](http://localhost:3000/chat).

To run a local production build, use `pnpm build` followed by `pnpm start`.

## Environment variables

Copy [`.env.example`](.env.example) to `.env` for local use. Keep credentials in the gitignored `.env` or in Vercel project settings. All variables below are server-side.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection used by the running app and the seed script. Use the pooled URL on Neon. |
| `DIRECT_URL` | Direct PostgreSQL connection used by Prisma CLI for migrations and migration status. Use the non-pooled URL on Neon. |
| `GEMINI_API_KEY` | Gemini API key for customer chat. The reviewer console and test suite don’t need a live model. |
| `GEMINI_MODEL` | Optional model override. Defaults to `gemini-3.1-flash-lite`. |
| `SESSION_SECRET` | Private signing value for customer and reviewer session cookies. Set it to at least 32 characters. |
| `DEMO_REVIEWER_SECRET` | Private access key a reviewer enters to open the demo queue. Use a separate value from `SESSION_SECRET`. |
| `ENABLE_DEMO_SESSIONS` | Defaults to `false`. Set it to `true` to list seeded customers and issue demo sessions. When disabled, new demo sign-ins are unavailable. |
| `STORE_TIME_ZONE` | Time zone used to interpret relative order dates such as “yesterday.” Defaults to `Asia/Karachi`. |
| `TEST_DATABASE_URL` | Dedicated PostgreSQL database for `pnpm test:backend`. Optional for local app use. |

For local PostgreSQL, `DATABASE_URL` and `DIRECT_URL` can use the same URL. A local URL looks like `postgresql://USER:PASSWORD@127.0.0.1:5432/support_op_console`. Use a separate database such as `support_op_console_test` for integration tests.

## Database commands

| Command | When to run it |
| --- | --- |
| `pnpm db:migrate` | Apply checked-in migrations to the database in `DIRECT_URL`. Run on initial setup and after pulling new migrations. |
| `pnpm db:generate` | Regenerate Prisma Client after a schema change. `pnpm dev`, `pnpm build`, and `pnpm check` also run it. |
| `pnpm db:seed` | Load synthetic customers and orders into the database in `DATABASE_URL`. Use it on demo and test databases. Rerunning it preserves changes to existing seeded orders. |
| `pnpm exec prisma migrate status` | Inspect the migration history of the database in `DIRECT_URL`. |
| `pnpm exec prisma migrate dev --name <name>` | Create and apply a migration after editing `prisma/schema.prisma`. Use a local development database and commit the generated migration. |

Browse the database relationships in the [SVG diagram](docs/schema.svg) or [PNG diagram](docs/schema.png). Run `pnpm db:erd` to regenerate both files. This requires Graphviz’s `dot` command and works without a database connection.

## Try the demo

1. Open **Customer chat** at `/chat`, choose **Demo Customer One**, and send `Refund order 1045.` to create a PKR 15,000 proposal for review.
2. Open the **Review queue** at `/` in a separate browser profile. Enter `DEMO_REVIEWER_SECRET` and select the request to see the proposed action, order details, policy rationale, and tool activity.
3. Approve to execute the action after a final eligibility check, or reject to close the review. To try concurrent approval, open the same pending proposal in two reviewer sessions. The second session receives the updated state.

Tabs in the same browser profile share a session cookie. Use separate profiles to keep chat and review signed in together.

Other seeded orders for Demo Customer One include `1041` (unpaid, eligible for cancellation), `1043` (eligible for automatic refund), `1044` (already shipped), and `1048` (already refunded). Order `2041` belongs to Demo Customer Two.

## API reference

The API uses JSON and an HTTP-only session cookie. Retain the cookie from sign-in when calling customer or reviewer endpoints. Use `Content-Type: application/json` for requests with a JSON body.

### Sessions

| Method and path | What it does |
| --- | --- |
| `GET /api/demo/session` | List available seeded customer identities when demo sessions are enabled. |
| `POST /api/demo/session` | Start a customer session with `{"role":"customer","userId":"demo-customer-1"}`, or a reviewer session with `{"role":"reviewer","accessSecret":"<reviewer access key>"}`. |
| `GET /api/session` | Return the current session’s role and subject, or `null` if signed out. |
| `DELETE /api/session` | Sign out by clearing the session cookie. |

### Customer chat

**`POST /api/messages`** requires a customer session and an `Idempotency-Key` header. The submitted `userId` must match the signed-in customer.

```json
{
  "userId": "demo-customer-1",
  "message": "Refund order 1043"
}
```

The response includes `requestId`, `conversationId`, `status`, and `reply` when available. Include `conversationId` on follow-up messages. Use a new idempotency key for each new message.

To retry a submission, resend the same key and original body. A request still processing returns `202`. Reusing its key with a different body returns `409`. If the first submission omitted `conversationId`, omit it on retries of that submission.

### Reviewer queue and decisions

These endpoints require a reviewer session.

| Method and path | What it does |
| --- | --- |
| `GET /api/support/requests` | List support requests. Use `status=escalated` for pending reviews. Pagination uses `page` and `pageSize`, defaulting to 1 and 20. |
| `GET /api/support/requests/:id` | Fetch the customer message, agent decision, current order, proposal, and tool activity. Use the support request ID. |
| `POST /api/support/escalations/:id/decision` | Approve or reject a proposal. Use the escalation ID and current version from the request detail. |

For example, submit `{"decision":"approve","version":1}` for a pending version-1 proposal. Use `"reject"` to decline it. A stale submission returns `409` with the current escalation so the reviewer can see the recorded outcome.

## Checks and deployment

Run `pnpm check` for lint, type checking, and unit tests. Run `pnpm build` to verify the production build.

### PostgreSQL integration tests

Create a dedicated test database and set `TEST_DATABASE_URL` to its URL. Export that variable in the shell you’ll use to prepare the database. Set `ENABLE_DEMO_SESSIONS=true`, `SESSION_SECRET`, and `DEMO_REVIEWER_SECRET` in `.env`. The suite creates database records and uses simulated Gemini responses.

```sh
export TEST_DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/support_op_console_test'
DIRECT_URL="$TEST_DATABASE_URL" pnpm db:migrate
pnpm db:generate
DATABASE_URL="$TEST_DATABASE_URL" pnpm db:seed
pnpm test:backend
```

### Vercel deployment

Connect the repository to Vercel and configure the [environment variables](#environment-variables) for the target environment. Apply checked-in migrations to that environment with `pnpm db:migrate` using its direct Neon URL. For a demo deployment, seed the demo database and enable demo sessions there. The Vercel build generates Prisma Client.

[GitHub Actions](.github/workflows/ci.yml) runs the project checks, the PostgreSQL integration suite, and a production build. See [CONTRIBUTING.md](CONTRIBUTING.md) for the review workflow, [SYSTEM.MD](SYSTEM.MD) for implementation details, and [ARCHITECTURE.md](ARCHITECTURE.md) for the assessment summary.
