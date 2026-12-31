---
name: dev
description: tereo dev command reference. Use when installing, building, starting the project locally, managing the Docker stack, running tests, running Prisma (generate, migrations), or running the pre-PR checks (format, import order, lint, types, licenses, package contents, version plan).
---

# tereo Dev Commands

<!-- project: tereo is one service, core (`packages/tereo`, port 4001; a `ROLE=worker` process
answers health on 4002), with its admin UI (`packages/tereo-ui`, served by core, dev server on
4000), the published packages `@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react`, and the
Playwright suite `packages/tereo-e2e`. The project CLI is `npm run cli -- <command>` in
`packages/tereo` (`provision`, `generate-secret`, `rewrap-master-key`, `register-core`,
`outbox-replay`, …). -->

Everything is a root npm script, an Nx target from a package's `project.json` or `package.json`,
Docker Compose, or Prisma run inside the service package. Commands say which directory they run
from; "root" is the repository root.

## Setup

```sh
fnm use            # or nvm use; reads .nvmrc (Node 26 for development)
npm ci
```

`engines.node` is pinned to the LTS major for a service (`26.x.x`) and a minimum for a library
(`>=22`); a library's code uses no API newer than that minimum.

## Root Scripts

Every repository has these (standards 4.2, 4.6, 7.1):

| Script                                | Runs                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `format` / `format:check`             | Prettier                                                                                            |
| `sort-imports` / `sort-imports:check` | `scripts/sort-imports.ts`: single-line imports longest first, then multi-line                       |
| `lint`                                | ESLint                                                                                              |
| `check`                               | `nx run-many -t check` (`tsc --noEmit` per package) and `tsc -p tsconfig.scripts.json`              |
| `license:check`                       | Production dependencies against the license allowlist                                               |
| `build`                               | `nx run-many -t build`                                                                              |
| `test:unit`                           | The `unit` test project(s)                                                                          |
| `test:types`                          | Type tests (`*.test-d.ts`) of the published packages                                                |
| `pack:check`                          | What `npm pack` would ship for each published package, its exports and dependencies (after `build`) |
| `readme:check`                        | Type-checks and runs every ` ```ts ` block in the published packages' READMEs (after `build`)       |
| `version-plan`                        | `nx release plan`: writes a file under `.nx/version-plans/`                                         |

<!-- project: tereo's extra root scripts: `e2e`, `e2e:all`, `e2e:ui` (the Playwright suite in
`packages/tereo-e2e`), and `test:int`, `test:e2e`, `helm:lint`, `docker:smoke` (`scripts/ci/`). Root `test:unit` runs the `test:unit` target, which only `tereo` has (its
`unit` vitest project); the SDK, mcp, react and UI suites are each project's `test` target. In
`packages/tereo`:

| Script | Runs |
| ------ | ---- |
| `dev` | `tsx watch --import ./src/telemetry/register.ts src/index.ts` |
| `test` | `../../docker/test/run.sh`: the **Docker** suite, not local vitest |
| `test:unit` / `test:int` / `test:local` | `vitest run --project unit` / `--project int` / both |
| `test:logs` / `test:clean` | `docker/test/run.sh logs -f runner` / `docker/test/run.sh down -v` |
| `db:generate`, `db:migrate:deploy`, `db:seed`, `db:studio` | `prisma generate`, `prisma migrate deploy`, the seed, `prisma studio` |
| `db:migrate` | `prisma migrate dev --create-only`: creates a migration, doesn't apply it |
| `openapi:lint` / `openapi:build` | `redocly lint` / lint and bundle to `openapi/bundled-openapi.yaml` |
| `cli` | The operator CLI |
-->

The scripts in `scripts/` are TypeScript run directly by Node (`node scripts/<name>.ts`): no
`tsx`, no build. The shared ones (`sort-imports.ts`, `check-licenses.ts`, `check-pack.ts`,
`check-readme-examples.ts`, `release-versions.ts`) are identical copies of the standards
repository's `shared/scripts/`; a change goes there first (standards 4.7). Sort specific files with
`node scripts/sort-imports.ts <path>...`.

## Nx Targets

Run with `npx nx run tereo:<target>`, or across projects with `npx nx run-many -t <target>`.

<!-- project:
| Project | Targets |
| ------- | ------- |
| `tereo` | `generate` (prisma generate), `build`, `check` (both after `^build` + `generate`), `dev` (no telemetry `--import`; prefer `npm run dev`), `test`, `test:unit`, `test:docker` (`./docker/test/run.sh`), `docker` (builds the image, UI included), `clean` |
| `@tereo-io/sdk`, `@tereo-io/mcp`, `@tereo-io/react` | `build`, `check`, `test`, `test:unit`, `clean` |
| `@tereo-io/mcp`, `@tereo-io/react` | `build`, `check`, `test` |
| `tereo-ui` | `build` (`vite build` → `dist/`, base `/`), `check` (tsc and `scripts/check-routes.mjs`), `dev` (`vite`, :4000), `test`, `clean` |
| `tereo-e2e` | `e2e` |
-->

## Before Creating a PR

CI runs each of these as its own step and fails on any (standards 8):

```sh
npm run format:check && npm run sort-imports:check && npm run lint && npm run check \
  && npm run license:check && npm run build && npm run test:unit && npm run test:types \
  && npm run pack:check && npm run readme:check
```

<!-- project: tereo's CI runs these jobs at once, and `ci` passes when `checks`, `integration` and
`smoke` do. `checks`, in order: `npm ci`, `npm run prisma:generate`, format, import order, lint,
the migrations-match-schema check, `npm run openapi:check` (the committed bundle must be current),
`npm run helm:lint`, type check, build, unit tests, UI tests. `integration`: `docker/test/run.sh`, its
shards spread over four runners. `smoke`: `npm run docker:smoke`. `e2e`: `npm run test:e2e`, scoped to
what a change affects. Every other check runs on every package (`nx run-many`). Locally: `npm run test:unit` and the focused
`int` tests in `packages/tereo` (or `docker/test/run.sh`), `npx nx run @tereo-io/sdk:test` if the SDK
changed, and `npm run openapi:lint` if the spec changed. -->

`npm run format` and `npm run sort-imports` fix what their checks report. Run the focused tests for
what you changed; CI runs the full suite.

A change to a released package needs a version plan: `npm run version-plan`, then commit the file in
`.nx/version-plans/`. A breaking change is `major`, also before 1.0. The PR description comes from
the `pr-description` skill.

<!-- project: tereo's version plans: the `core` group (`tereo` and `tereo-ui`, which versions the
image and chart), `@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react`. -->

## Running Tests

- Unit tests need no `.env`, database, Redis or server.
- While working, run the focused tests (one file, or a tag expression); the full suite runs in CI,
  or once at the end.
- Details: the `test` skill.

<!-- project: in `packages/tereo`: `npm run test:unit` (no `.env`, database or Redis);
`npm run test:int` against local Postgres and Redis; one file with
`npx vitest run --project int src/tests/routes/v1/admin/users/users.test.ts`; by tag with
`npm run test:local -- --tags-filter "auth && race"` (`npx vitest --list-tags`). The `int` project
reads `.env` and points it at the dev Postgres's `<db>_test` database and Redis db 1
(`TEST_DATABASE_URL` / `TEST_REDIS_URL` override them, `TEST_PORT` moves the server); `globalSetup`
migrates and seeds it. It starts its **own server on port 4001**, so stop `npm run dev` or the
compose `core` container first. tereo has no `docker-compose.test.yml` stack and no Tereo
dependency (it is Tereo): `docker/test/run.sh` runs the suite in throwaway Docker stacks instead,
`TEST_SHARDS` (default 4) at once. SDK tests: `npx nx run @tereo-io/sdk:test`. Where a test goes:
`packages/tereo/src/tests/README.md`. -->

## Starting Development (services)

<!-- project: tereo is Tereo, so there is no Tereo container to start beside it:

```sh
npm ci
docker compose up -d postgres redis                      # host ports 5442 / 6389
cp packages/tereo/.env.example packages/tereo/.env       # no keys needed
cd packages/tereo
npx prisma generate && npx prisma migrate deploy && npx tsx src/scripts/seed.ts
npm run dev                                              # http://localhost:4001
```

The admin UI: `npm run dev` in `packages/tereo-ui` (`cp .env.example .env.development.local`
first) → http://localhost:4000, calling core cross-origin; core's `UI_BASE_URL` defaults to :4000
outside production. The whole stack: `docker compose up --build` from the root builds the image (UI
included), runs the `migrate` service (`docker/migrate-and-seed.sh`: migrations and the seed), then
starts `core` on 4001, serving the UI at `/`. Host ports: `CORE_POSTGRES_PORT` (5442),
`CORE_REDIS_PORT` (6389), `CORE_PORT` (4001). Keys are generated into `core.secrets` on first
start. First-boot setup: until an admin exists, each start logs a one-time setup token
(`docker compose logs core | grep "not set up"`); complete it at `/setup` or with
`POST /v1/setup` (README, *Create the first admin*). -->

## After Prisma Schema Changes (services)

1. Edit `prisma/schema.prisma`.
2. `npm run db:migrate -- --name <what_changed>`: creates the migration without applying it.
3. Edit the generated SQL only where Prisma can't express something: append raw SQL for range
   partitioning, partial/opclass indexes and CHECK constraints. On a partitioned table delete the
   PK-reset statement Prisma emits, only that statement.
4. `npm run db:migrate:deploy`, then regenerate the client if it didn't. The test setup migrates
   the test database on the next run.

## After Changing Permissions, Roles or Event Types (services)

Regenerate the Tereo provisioning document (`npm run tereo:provisioning`) and commit it with the
source; a unit test fails when it is stale. Restart the test stack's Tereo so it applies it.

## Docker (services)

| Command                               | Purpose                                                 |
| ------------------------------------- | ------------------------------------------------------- |
| `docker compose up -d postgres redis` | Backing services for `npm run dev`                      |
| `docker compose up --build`           | The whole stack, built from source                      |
| `docker compose logs -f core`         | Tail the service                                        |
| `docker compose down`                 | Stop, keep data                                         |
| `docker compose down -v`              | Stop **and delete** the database and volumes; ask first |

## Troubleshooting

- `pack:check` or `readme:check` says `dist/…` is missing → `npm run build` first.
- `license:check` fails on a new dependency → pick another, or get a maintainer's approval and add
  it to `license-exceptions.json` and `NOTICE`.
- An engine warning on install → use the Node version in `.nvmrc`.
- (services) `.env not found` from vitest → copy `.env.example` to `.env` in the service package.
- (services) `EADDRINUSE` in tests → a dev server or the compose stack holds the test port.
- (services) Missing model or field types → regenerate the Prisma client.

<!-- project: tereo's own:
- The partitioned tables (`audit_log_entries`, `webhook_deliveries`, and `notifications` and
  `deliveries` in the `notifications` schema) are where Prisma emits the PK-reset statement.
- Permissions, roles, buckets and event types: tereo has no provisioning document to regenerate.
  Core's are declared in `packages/tereo/src/definitions/` and registered by `registerCore()` on
  every start, so restart core; removing one retires it after `REGISTRY_RETIREMENT_GRACE_HOURS`.
- Docker: the service is `core`, not `tereo` (`docker compose logs -f core`), and its backing
  services are `postgres redis` only. `npx nx run tereo:docker` builds the image tagged `tereo`.
- `npm test` in `packages/tereo` is the Docker suite, not local vitest.
- UI login fails with an invalid `redirect_uri` → the login client accepts only
  `${UI_BASE_URL}/callback` for the `UI_BASE_URL` core last started with; fix it and restart core.
- Lost the setup token → restart core; each start logs a new one while setup is pending. -->

## Prisma and Destructive Database Commands (services)

Prisma detects when an AI agent runs it and refuses destructive commands (`prisma migrate reset`,
`prisma db push --force-reset`, `prisma db push --accept-data-loss`) with a message telling the
agent to stop and ask. The override is the `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION` env var.

**Never set that variable on your own judgment, and never work around the guard**: no
`DROP SCHEMA` through `psql`, no `docker compose down -v` to get the same effect. Stop and tell the
user the exact command, why you want it, that it irreversibly destroys the data, and which database
it would hit (dev or test). Only if the user then explicitly consents in their own reply may the
command be rerun with the variable set, as Prisma's message describes.

## DO

- Run the CI checks before pushing
- Add a version plan for every changed released package
- (services) Run Prisma and vitest from the service package; generate migrations with
  `--create-only` and review the SQL before applying

## DON'T

- Don't publish by hand: releases go through the version-bump PR and `publish.yml`
- Don't edit a shared script in `scripts/` here; change it in the standards repository
- (services) Don't point tests at the dev database
- (services) Don't run `prisma migrate reset`, `db push --force-reset` or `docker compose down -v`
  without the user's say-so
