# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project overview

**Tereo** (`tereo`) is a reusable application core — auth, file storage, webhooks, notifications,
audit logging. It is deployed **once per app**, never as a shared instance: each app gets its own
core, database, signing keys, admin user, and buckets.

It is **one service** — `packages/tereo`, port 4001 (a `ROLE=worker` process answers health on 4002) — with one Postgres database (a schema
per area: `auth`, `files`, `webhooks`, `notifications`, `audit`, plus `core` for the outbox). The
other packages are `@tereo-io/sdk`, which app services use to reach core, and the admin UI,
`packages/tereo-ui` (Vite + React, port 4000 in development), which calls core directly and is
built on [`@kosmeo-ui/react`](https://github.com/vivo-us/kosmeo-ui) from npm. Its production build ships in
core's image and core serves it at `/`, around core's API under `/v1`.
The Helm chart is `charts/tereo` (external Postgres and Redis; migrations as a hook), released with
the image at the same version.
`@tereo-io/mcp` (`packages/tereo-mcp`) lets an app service serve MCP tools to clients that sign in through core, each tool gated by a Tereo permission, with instructions that may depend on the caller, resources, and `ui` links from tools to `ui://` resources (MCP Apps).
`tereo-e2e` (`packages/tereo-e2e`) holds the Playwright browser tests of the admin UI against a real core.
`@tereo-io/react` (`packages/tereo-react`) signs an app's React UI in through core (OAuth with PKCE, token renewal, permission checks, live updates from core's socket).
Calls to third-party APIs go through the request handler [`@dianemo/core`](https://github.com/vivo-us/dianemo)
(in `@tereo-io/sdk`). Core's own outbound HTTP — webhook delivery, OIDC discovery and token calls,
SMTP — does not use it.

Read [README.md](README.md) first; its _Current state_ section lists what is done and what is not.

**How app services fit in:**

- App services do not register. A deploy declares them in **provisioning documents**: a folder of JSON
  (`PROVISIONING_PATH`, `utils/provisioning/`, [docs/provisioning.md](packages/tereo/docs/provisioning.md)),
  each with a `version` and a `service` (permissions, system roles, buckets, event types, `access`,
  webhooks), `clients` and custom `roles`. Core validates the whole set across documents and applies
  it in one transaction at every start and with `npm run cli -- provision`; all-or-nothing, secrets
  by env-var name, access follows the role, dropped items retire
  ([docs/registry.md](packages/tereo/docs/registry.md)). Its rows are `provisioned` and read-only
  through the admin API (`409 managed_by_provisioning`).
- First launch: core generates its keys into `core.secrets` and logs a setup token (or accepts `SETUP_TOKEN`) until
  `POST /v1/setup` creates the first admin, through the admin UI's setup screen.
- App services use **one SDK, `@tereo-io/sdk`** (`packages/tereo-sdk`): `createCoreClient` over one set
  of credentials, the provisioning document types, and `core.outbox` for audit entries and events in the app's
  own transactions.

## Layout

`packages/tereo` is one ordinary package, shared by every area:

| Path                                                          | Holds                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/index.ts` / `app.ts` / `worker.ts`                       | Entry point, Express app, background work. `ROLE` = `all` / `api` / `worker`                                                                                                                                                                                                                                                   |
| `src/env.ts`                                                  | The one env schema. `src/preload.ts` must be the first import of every entry point                                                                                                                                                                                                                                             |
| `src/telemetry/`                                              | OpenTelemetry, loaded with `--import` before the app (see `docs/telemetry.md`)                                                                                                                                                                                                                                                 |
| `src/definitions/`                                            | Core's own declaration (`CORE_DECLARATION`: permissions, system roles, buckets, event types — registered on every start), its service row and reserved namespaces, default org, system user                                                                                                                                    |
| `src/routes/`                                                 | Mirrors the URL. `index.ts` is the root: `health/`, `oauth/`, `scim/` and `well-known/` at the root, core's own API under `v1/` (`account/`, `admin/`, `setup/`, `files/`, `webhooks/`, `notifications/`, `audit/`, `password-reset/`, `email-verification/`, `password-setup/`), and last the admin UI's build, served at `/` |
| `src/middleware/`, `src/utils/`, `src/utils/db/`, `src/jobs/` | Shared. `db` is one object across all tables                                                                                                                                                                                                                                                                                   |
| `src/websocket/`                                              | socket.io on `/ws` (Redis adapter): pushes permission changes to signed-in users                                                                                                                                                                                                                                               |
| `src/cli/`                                                    | Operator commands, `npm run cli -- <command>` (e.g. `rewrap-master-key`)                                                                                                                                                                                                                                                       |
| `src/scripts/seed.ts`                                         | Idempotent seed, run after every migrate                                                                                                                                                                                                                                                                                       |
| `src/tests/`                                                  | Mirrors `src/`: `<base>[.<aspect>][.unit].test.ts`, `flows/`, `conventions/`; `setup/`, `support/`, `fixtures/` are not tests. Two projects, `unit` (no server) and `int` (one real server). Rules and a "where does my test go" list: [src/tests/README.md](packages/tereo/src/tests/README.md)                               |
| `docs/`                                                       | Per-area reference notes                                                                                                                                                                                                                                                                                                       |

## Key conventions

- **The [VIVO coding standards](https://github.com/vivo-us/vivo-coding-standards) apply in full**;
  the skills in `.claude/skills/` carry them. What follows is how they land in tereo, plus its own
  rules.
- **Protocol endpoints keep their RFCs.** OAuth 2.0/OpenID Connect (`/oauth/**`, `/.well-known/**`)
  and SCIM 2.0 (`/scim/**`) follow their specifications wherever the standards differ: request and
  response shapes, error bodies, status codes, pagination, headers. Never change one to meet a
  standard; propose an exception in the standards repo instead (vivo-us/vivo-coding-standards#8,
  open, adds it to section 5.15). Convention tests list these routes as exceptions, with the RFC as
  the reason.
- **Style is enforced by CI** ([docs/code-style.md](docs/code-style.md)): Prettier, import order
  (single-line imports longest first, then multi-line — `npm run sort-imports`), ESLint, `tsc`. Run
  `npm run format && npm run sort-imports && npm run lint` before committing. A change to `@tereo-io/sdk`, `@tereo-io/mcp`, `@tereo-io/react`, or
  to `tereo` or `tereo-ui` (one release group, `core`, whose version tags the image), needs a
  version plan (`npm run version-plan`).
- **Public contracts are frozen** ([docs/stability.md](docs/stability.md)): from 1.0 the `/v1` API, OAuth/SCIM,
  events, token claims, env vars, Helm values, CLI commands, provisioning schema and the packages' exports
  change by addition only; removing or tightening needs `/v2` or a major, after a deprecation window of 6+
  months. Snapshots: `packages/tereo/openapi/frozen/v1.yaml` and `packages/tereo/contracts/v1/*.json`,
  compared by `frozenOpenapi` and `frozenContracts` convention tests. Run `npm run contracts:freeze -w tereo`
  only to record a reviewed addition, never to make a failing compare pass. Status or error-code changes,
  changed meaning, default changes, production-only env refinements, unread Helm keys and the packages'
  exports are review-only (the doc lists them).
- **ESM only.** Every package is `"type": "module"` with `.js` extensions on all relative imports,
  including directory imports (`./oauth/index.js`, not `./oauth`).
- **Route layout** (`routes` skill; `tests/conventions/routeLayout.unit.test.ts`): folders mirror the URL; each
  `index.ts` is one router and only wires routes; handlers in `controllers.ts`, Zod in `schemas.ts`,
  route-local middleware in `middleware.ts`; every `:param` is mounted from its own singular folder
  (`/webhooks/:id` → `webhooks/webhook/`); register static paths, then `:param` mounts, then `/`.
- **Validation**: always Zod — `validateBody/Params/Query` from `utils/validateReq.ts`, Zod schemas for
  env vars.
- **Errors**: use the error classes from `utils/errors.ts` — never `res.status(400).json(...)` directly.
- **Auth**: `requireAuth` + `requirePermission()` from `middleware/auth.ts` on all protected routes.
  Tokens are verified in-process. Permissions are hierarchical (`utils/permissions.ts`) — `write`
  includes `read`, `archive` includes `write`, `delete` includes `archive`, `admin` includes all. There is no test-mode shortcut: tests use real users and
  tokens from `src/tests/support/principals.ts`.
- **Declared, not seeded**: core's permissions, system roles, buckets and event types live in
  `definitions/` and are registered on start (`registerCore()`); removing one there retires it a day
  later. Admins never create permissions or edit system roles. Tests make their own under the test
  service (`src/tests/support/testService.ts`), never under core, whose declaration would retire them.
- **Actors**: every "who" column (`created_by`, `user_id`, `writer_user_id`, …) is a foreign key into
  `auth.users`. Clients act as their service-account user; core acts as `SYSTEM_USER_ID`
  (`definitions/systemUser.ts`). Users and organizations are deactivated or archived, never deleted.
- **Audit and webhooks**: in the mutation's transaction, call `logAuditTx(tx, …)` (inserts the entry
  directly) and `emitTx(tx, …)` (writes `core.outbox`; the worker's reaper fans it out) from
  `utils/outbox.ts`. Event types must be listed in `definitions/eventTypes.ts`.
- **Migrations**: generated by Prisma (`migrate dev --create-only`), with raw SQL appended only for
  what Prisma cannot express — range partitioning, partial and opclass indexes, CHECK constraints. On
  the partitioned tables (`audit_log_entries`, `webhook_deliveries`, and `notifications` and
  `deliveries` in the `notifications` schema) Prisma will emit a PK-reset statement Postgres
  rejects; delete only that statement. The first migration (`20261208000000_baseline_1_0`) is the 1.0 baseline, a schema dump (with the rows core needs before its first start), not Prisma output; never edit it (its checksum is recorded wherever it ran). It replaced the 36 migrations of 0.x. `adopt-baseline` (`utils/db/migrationBaseline.ts`; `npm run cli -- adopt-baseline [--dry-run]` from a checkout, or `node dist/scripts/adoptBaseline.js [--dry-run]` in the migrate image; the image runs it, needing only `DATABASE_URL`, before `prisma migrate deploy`) rewrites `_prisma_migrations` of a 0.10.0 database to the baseline, refusing unless every old migration is recorded and the schema equals `migrationBaseline/schema.json` (partitions the partition job created and NOT NULL constraint rows are ignored; NOT NULL is compared by column); it is a no-op on a fresh or adopted database. It goes in 2.0, with `legacyChain.ts` and `schema.json`. CI checks that `schema.prisma` matches the migrations.
- **Database boundary**: Prisma is used only inside `utils/db/` (`db` is the one object); everything
  else calls it. `tests/conventions/dbBoundary.unit.test.ts` enforces it.
- **Transactions**: open them with `withTransaction` (`utils/db/prisma.ts`); it refuses to nest.
- **List paging** (standards 5.15): cursor lists use `pageWindow` (`utils/cursor.ts`) and `findPage`
  (`utils/db/page.ts`); every list takes `includeTotal=true`.
- **Websocket messages** go through `utils/realtime.ts`, never `io.emit` from a route: the change's
  transaction writes a `socket` row to `core.outbox` (`notify…Tx` / `disconnect…Tx`), and after commit
  only the worker's socket lane sends it. Nothing goes out for a rollback; API pods never emit.
- **Raw SQL** names tables with their schema (`"files"."objects"`) — there is no `public` schema.
- **Logging**: JSON via Pino, object first (`logger.info({ meta }, "msg")`), with `request_id` added
  during a request and `trace_id`/`span_id` during traced ones. Errors go under `err`
  (`logger.error({ err }, "msg")`), which Pino serializes with its stack.

## Local development

```sh
npm install
docker compose up -d postgres redis           # host ports 5442 / 6389
cp packages/tereo/.env.example packages/tereo/.env   # no keys needed
cd packages/tereo
npx prisma generate && npx prisma migrate deploy && npx tsx src/scripts/seed.ts
npm run dev                                   # http://localhost:4001
npm run test:unit                             # no database or Redis needed
npm run test:int                              # uses <db>_test and Redis db 1 (TEST_DATABASE_URL overrides)
npm run test:local -- --tags-filter "auth && race"   # a tag expression; npx vitest --list-tags
```

From the repo root: `npm test -w @tereo-io/sdk` (also `@tereo-io/mcp`, `@tereo-io/react`) and
`npm run e2e` (browser tests, `npm run e2e:all` adds the `@slow` ones, `e2e:ui` opens Playwright's UI).

The admin UI in development (core's `UI_BASE_URL` defaults to :4000 outside production):

```sh
cd packages/tereo-ui                          # cp .env.example .env.development.local
npm run dev                                   # http://localhost:4000, calling core on :4001
```

`docker compose up` builds the image from source — the UI included — runs `migrate` (migrations +
seed) and then core, with the UI at http://localhost:4001. `docker/test/run.sh` runs the suite in
isolated stacks, one per shard (`TEST_SHARDS`, default 4), against a fixture UI build. Neither needs a `.env`.

**URL layout**: core's own API is under `/v1` (`routes/v1/`); `/oauth`, `/.well-known`, `/health`,
`/scim`, `/assets` and `/ws` stay at the root. The admin UI takes every other path — `RESERVED_PREFIXES` in
`utils/ui.ts` lists core's (the UI's `check` script keeps its routes clear of them).

**The UI under core** is built with base `/` and served from `UI_DIST_PATH` (default
`packages/tereo-ui/dist`; skipped with a log line when absent). `UI_BASE_URL` — redirects,
CORS default, share unlock page, and the login client's `${UI_BASE_URL}/callback` — defaults to
`PUBLIC_URL` in production; compose sets it to `http://localhost:4001`.

**API docs** (`/docs` in the UI) render `packages/tereo/openapi/bundled-openapi.yaml`, which
the UI's `openapi:sync` (run by its `dev` and `build`) copies into `public/openapi/` — gitignored, and
only a warning when the source is missing. The page is lazy-loaded; Redoc stays out of the main bundle.

**Keys** come from env if set, otherwise from `core.secrets`, generated on first start —
`loadKeys()` (`utils/keys.ts`) must run before anything signs, verifies or decrypts. The seed creates
no person; the first admin comes from setup (`utils/setup.ts`). App services come from
provisioning documents (nothing registers over HTTP); `POST /v1/admin/services` makes one that declares nothing.

`@tereo-io/sdk` depends on the published `@dianemo/core` `^2.0.0`. `tereo` depends on the SDK
only for `@tereo-io/sdk/realtime` (websocket events, rooms, refusal codes), which imports nothing;
nothing in `tereo` uses `@dianemo/core`.

**Health**: `/health/live` (liveness: the process answers), `/health/ready` (readiness: fails once
shutdown starts, never for Postgres or Redis; core listens only after start-up), `/health` (dependencies).

## What not to do

- Do not add external API integrations here. They belong in
  [dianemo-plugins](https://github.com/vivo-us/dianemo-plugins).
- Do not reintroduce a vendored copy of the request handler. Depend on `@dianemo/core`.
- Do not call `io.emit` or send on a socket from a route; go through `utils/realtime.ts`.
- Do not use Prisma outside `utils/db/`.
- Do not put test permissions or roles under core's declaration; use the test service.
- Do not add a test-mode auth shortcut; tests use real users and tokens.
- Do not build from another repository's checkout; use its published images and packages.
