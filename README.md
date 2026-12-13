# Support Operations Console

A Next.js app for customer support chat and human review of refund and cancellation requests. It uses PostgreSQL with Prisma for orders and audit records, and Gemini for the support agent.

## Run locally

Use Node.js 22, pnpm 12.14.0, and a PostgreSQL database. For local PostgreSQL, create an empty database such as `support_op_console` using `createdb` or your database client. You can also use an empty Neon database.

1. Install dependencies and create a local environment file.

   ```sh
   pnpm install
   cp .env.example .env
   ```

2. Set the database URLs and credentials in `.env` using the [environment variables](#environment-variables) below. Set `ENABLE_DEMO_SESSIONS=true` to use the synthetic customer profiles and the public reviewer shown on the sign-in page. [Configure a private reviewer login](#reviewer-login) for other data.
3. Apply the migrations and load the demo data.

   ```sh
   pnpm db:migrate
   pnpm db:generate
   pnpm db:seed
   ```

4. Start the app with `pnpm dev`. Open the [sign-in page](http://localhost:3000/login) and choose the [reviewer portal](http://localhost:3000/reviewer) or [customer portal](http://localhost:3000/customer).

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
| `REVIEWER_EMAIL` | Email address for the configured reviewer account. |
| `REVIEWER_PASSWORD_HASH` | Salted password hash printed by `pnpm reviewer:hash`. Enter the original password on the sign-in page. |
| `ENABLE_DEMO_SESSIONS` | Defaults to `false`. Enables demo customers and, when reviewer credentials are empty, the public reviewer account. Use it for synthetic data. |
| `STORE_TIME_ZONE` | Time zone used to interpret relative order dates such as “yesterday.” Defaults to `Asia/Karachi`. |
| `TEST_DATABASE_URL` | Dedicated PostgreSQL database for `pnpm test:backend`. Optional for local app use. |

For local PostgreSQL, `DATABASE_URL` and `DIRECT_URL` can use the same URL. A local URL looks like `postgresql://USER:PASSWORD@127.0.0.1:5432/support_op_console`. Use a separate database such as `support_op_console_test` for integration tests.

## Reviewer login

For the demo, enable `ENABLE_DEMO_SESSIONS` and leave `REVIEWER_EMAIL` and `REVIEWER_PASSWORD_HASH` empty. Use the credentials displayed on `/login`. This reviewer can only see and act on requests from demo customers.

To configure a private reviewer, set `REVIEWER_EMAIL` to the address the reviewer will use. Run the following in Bash or Zsh and enter a password of at least 12 characters when prompted.

```sh
printf 'Reviewer password: ' >&2
IFS= read -rs reviewer_password
printf '\n' >&2
printf '%s' "$reviewer_password" | pnpm --silent reviewer:hash
unset reviewer_password
```

Copy the printed hash to `REVIEWER_PASSWORD_HASH`, then use that email and the original password on `/login`. Restart the local app after changing credentials. A configured reviewer signs in independently of the customer demo setting.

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

1. Open the **Customer portal** at `/customer`, choose **Demo Customer One**, and send `Refund order 1045.` to create a PKR 15,000 proposal for review. Press Enter to send or Shift+Enter to insert a new line.
2. Sign in at `/login` to open the **Reviewer portal** at `/reviewer`. Select the request to see the proposed action, order details, policy rationale, and tool activity.
3. Approve to execute the action after a final eligibility check, or reject to close the review. To try concurrent approval, open the same pending proposal in two reviewer sessions. The second session receives the updated state.

The customer and reviewer portals have separate session cookies. Use two browser profiles to simulate concurrent reviewer sessions.

Other seeded orders for Demo Customer One include `1041` (unpaid, eligible for cancellation), `1043` (eligible for automatic refund), `1044` (already shipped), and `1048` (already refunded). Order `2041` belongs to Demo Customer Two.

## API reference

The API uses JSON and separate HTTP-only session cookies for customer and reviewer access. Retain the relevant cookie when calling a protected endpoint. Use `Content-Type: application/json` for requests with a JSON body.

### Sessions

| Method and path | What it does |
| --- | --- |
| `GET /api/demo/session` | List available seeded customer identities when demo sessions are enabled. |
| `POST /api/demo/session` | Start a demo customer session with `{"role":"customer","userId":"demo-customer-1"}`. |
| `POST /api/session` | Sign in as a reviewer with JSON fields `email` and `password`. |
| `GET /api/session?role=<role>` | Return the requested session or `null` if signed out. Use `customer` or `reviewer` as the role. |
| `DELETE /api/session?role=<role>` | Clear the session cookie for the given role. |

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

Create a dedicated test database and set `TEST_DATABASE_URL` to its URL. Export that variable in the shell you’ll use to prepare the database. Set `ENABLE_DEMO_SESSIONS=true` and `SESSION_SECRET` in `.env`. The suite creates database records and uses temporary reviewer credentials and simulated Gemini responses.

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
