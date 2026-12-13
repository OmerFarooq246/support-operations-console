# Contributing

## Workflow

1. Branch from `main` and open a pull request for each focused change.
2. Describe the behavior that changed, list the checks you ran, and call out any database migrations or environment variables.
3. Wait for the `CI / Checks` job and review. Resolve blocking findings before using GitHub's **Squash and merge** option.

## Branch names and pull requests

Use `<type>/<short-kebab-case-description>` for branches. Use Conventional Commit style for the pull request title so it can serve as the squash commit message.

| Type | Branch | Pull request title |
| --- | --- | --- |
| `feat` | `feat/reviewer-queue` | `feat(console): show requests awaiting review` |
| `fix` | `fix/refund-threshold` | `fix(policy): route threshold refunds to review` |
| `test` | `test/concurrent-approval` | `test(api): cover competing reviewer approvals` |
| `ci` | `ci/postgres-checks` | `ci(db): verify migrations against PostgreSQL` |

Other useful types include `refactor`, `docs`, `chore`, and `perf`. Choose a scope that identifies the affected area, such as `api`, `agent`, `policy`, `console`, `db`, or `ci`. Use lowercase types and scopes. Keep code, documentation, and review text concise and avoid em dashes.

## Local validation

Follow the [local setup instructions](README.md#local-backend-setup) and use Node.js 22 and the pnpm version in `package.json`. Read the installed Next.js guides as directed by [AGENTS.md](AGENTS.md) before changing framework code. Use [SYSTEM.MD](SYSTEM.MD) for implementation behavior and [ARCHITECTURE.md](ARCHITECTURE.md) for the assessment summary.

- Run `pnpm check` to generate Prisma Client, lint, typecheck, and run unit tests. Unit tests run without a database or model credentials.
- Run the [PostgreSQL integration suite](README.md#checks-and-deployment) for changes to persistence, order ownership, execution policy, or reviewer decisions. It creates data, so point `TEST_DATABASE_URL` at a dedicated migrated and seeded test database. Keep real credentials in the local `.env` or in the deployment environment.
- Run `pnpm build` for changes that can affect bundling or deployment. Include Prisma schema changes and the corresponding SQL migration in the same pull request.

## Review priorities

Prefix actionable findings with a priority and describe the defect, its impact, and a practical fix. If multiple findings remain, use the highest unresolved priority to summarize the review.

| Priority | Meaning | Merge guidance |
| --- | --- | --- |
| `P0` | Critical exposure, destructive data loss, or widespread failure | Fix immediately and block merge. |
| `P1` | Serious correctness, access control, or reliability defect | Fix before merge. |
| `P2` | Limited defect or meaningful maintainability issue | Resolve or agree on an explicit deferral. |
| `P3` | Minor readability or maintenance improvement | Non-blocking. |
| `P4` | Optional polish | Non-blocking. |

For example, `P1: Approval can write a second refund when two requests race. Keep the payment write and decision update in the same transaction and retain the database uniqueness constraint.`

## CI and deployment

[GitHub Actions](.github/workflows/ci.yml) runs the local checks, migrates and seeds a disposable PostgreSQL service, runs the backend integration suite, and builds the application. Vercel's Git integration owns previews and production deployments after the repository is connected. Apply database migrations to the correct Neon environment as described in the [deployment notes](README.md#checks-and-deployment).
