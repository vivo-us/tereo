---
name: new-feature
description: End-to-end checklist for adding a feature to this service — declaration, schema, routes, transaction with audit, events and realtime hints, OpenAPI, tests, SDK, UI, docs and version plan
disable-model-invocation: true
argument-hint: "<feature-name> [area]"
---

# New Feature Checklist

End-to-end guide for adding **$ARGUMENTS** to the service.

The service is one package, `packages/tereo`, with one Postgres database and a schema per area.
Paths below are relative to `packages/tereo` unless they start with `packages/`. Commands are in
the `dev` skill; patterns in `backend`, `routes`, `outbox`, `openapi`, `test`, `docs` and `ui`.

Worked example: the projects area of the service template in the
[VIVO coding standards](https://github.com/vivo-us/vivo-coding-standards) repository
(`templates/service/packages/exampleo/`, documented in its `docs/projects.md`). Each step names the
template file to follow.

<!-- project: tereo's areas are auth (with groups, SCIM, branding, integrations), files, webhooks,
notifications and audit, each with its own Postgres schema, plus setup and the service registry.
Core declares its own permissions, roles, buckets and event types in `src/definitions/` (not a
provisioning document), and writes audit entries and events with `logAuditTx`/`emitTx`. There is
no design doc; read the area's page in `packages/tereo/docs/` first. -->

Before you start: the service stays generic. A need specific to one consuming app belongs in that
app, through the service's public API and provisioning documents.

## Step 1: Declaration (`src/definitions/`)

- [ ] Permissions `tereo.<area>.<level>`, declaring only the levels the feature uses:
      `read < write < archive < delete < admin`, each including the ones before it. These five are
      the only levels: an action that seems to need its own (export, private reads) gets the level
      it belongs to, or its own area. Add each to the `PERMISSIONS` constant
      (`definitions/tereoDeclaration.ts`)
- [ ] Roles, only if an existing role shouldn't simply cover the new permissions
- [ ] Webhook event types `tereo.<resource>.<verb>`: in the `-sdk` package's event list and
      with a description in the declaration
- [ ] `npm run tereo:provisioning`, and commit the regenerated document with the source
- [ ] Never declare under another service's namespace

## Step 2: Database (`prisma/schema.prisma`, `src/utils/db/`)

- [ ] The model with `@@schema("<schema>")`, `@@map("snake_case_table")`, `@map("snake_case")`
      columns; `id String @id @default(uuid(7)) @db.Uuid`; `organizationId` when
      organization-owned; actor columns (`createdBy`, `updatedBy`) holding Tereo user ids;
      `createdAt`, `updatedAt`; `archivedAt` for anything retired, never deleted; `@@index` the
      columns lists filter on
- [ ] `npm run db:migrate -- --name <name>`; append raw SQL only for partitioning, partial/opclass
      indexes and CHECK constraints; on a partitioned table delete only the PK-reset statement
- [ ] A table that grows without bound gets a retention job, its period in configuration; a
      high-volume one is range-partitioned by month, or by day when a month is too large to drop at
      once (`utils/partitions.ts`)
- [ ] Raw SQL names the schema (`"<schema>"."projects"`)
- [ ] `src/utils/db/<table>.ts` (find, list, create, update, archive, …), each write taking an
      optional `tx`; add it to `src/utils/db/index.ts` (`utils/db/projects.ts`)

## Step 3: Access

- [ ] Add or extend the access rule where the service decides access, never inline in a controller
- [ ] Rows from another organization, or rows the caller may not read, are 404s

## Step 4: Routes (`src/routes/v1/`)

Follow the `routes` skill (`routes/v1/projects/`).

- [ ] `schemas.ts`: `z.strictObject` bodies, `z.guid()` params, the list's `defineList` and its
      query schema with its filters (`utils/cursor.ts`), with an index for each sort field
- [ ] `controllers.ts`: `validateBody/Params/Query`; `callerOf(req)`; `db.*`, never Prisma;
      error classes, never `res.status(…).json(…)`; lists answer the list's `page(…)`, `{ data, hasMore, limit, nextCursor, prevCursor }`;
      decide whether the list offers `includeTotal`
- [ ] `ETag` on the resource's `GET` and writes; `If-Match` → 412 on updates, checked under a row
      lock (`project/controllers.ts`'s `lockForWrite`)
- [ ] `index.ts`: `requirePermission(PERMISSIONS.…)` on every route; `idempotent` on `POST`s;
      item routes in a singular `:param` folder (`Router({ mergeParams: true })`)
- [ ] `requireAuth` is already mounted above (once, on the highest router covering no public
      route); a public route is mounted before it, under `/v1`
- [ ] A user-supplied URL is fetched only through `utils/ssrfGuard.ts`; a third-party API only
      through `@dianemo/core`
- [ ] A secret the feature stores is sealed (`utils/encryption.ts`), write-only, never logged
- [ ] A new error code goes in `docs/errors.md`
- [ ] ESM `.js` on every relative import; `npm run sort-imports`

## Step 5: Transaction, Audit, Events, Realtime

Follow the `outbox` skill (`routes/v1/projects/controllers.ts`'s `createProject`).

- [ ] Each mutation runs in `withTransaction(async (tx) => …)`, opened in the controller
- [ ] `audit(tx, { userId, organizationId, action, entityType, entityId, … })`, with
      `computeChanges(old, new)` for updates
- [ ] `emit(tx, { organizationId, eventType, entityType, entityId, data })`
- [ ] A realtime hint (`publish(tx, rooms, message)`) if a UI shows the resource; its message type
      and room helper in the `-sdk` package
- [ ] No network call inside the transaction; cache invalidation after commit
- [ ] A new background job is safe on many workers (`FOR UPDATE SKIP LOCKED`, an advisory lock or a
      Redis lock with an expiry)
      and scheduled in `worker.ts`

## Step 6: OpenAPI (`openapi/`)

- [ ] Path file `openapi/paths/<area>/<resource>.yaml`, keyed by the full path (`/v1/…`)
- [ ] Each operation's permission as its security scope (`BearerAuth: [<permission>]`) **and** in
      a **Required permissions** block; public operations `security: []`
- [ ] Schemas in `openapi/components/<area>/schemas.yaml`; a tag in that area's `x-tagGroups`
- [ ] Webhook definitions for new event types
- [ ] `npm run openapi:build` and commit the bundle

## Step 7: Tests (`src/tests/`)

Follow the `test` skill (`tests/routes/v1/projects/`).

- [ ] `tests/routes/<URL path>/<folder>.test.ts`, plus `.validation.unit` and `.permissions` files;
      `// @module-tag` lines first; 800 lines at most per file
- [ ] Real Tereo tokens of the test clients; a client per access level the feature adds, declared in
      the test provisioning document. No test-mode auth
- [ ] Cover: create, read, update, archive/restore, list with cursor pagination (each sort and
      filter, a refused filter, paging back with `prevCursor`, the total or its refusal, and a
      cursor read with another sort or filters is 400 `invalid_cursor`), 412 on a stale `If-Match`
- [ ] Cover: 403 without the permission, 400 on bad input, 404 on unknown or unreadable ids
- [ ] The audit and webhook outbox rows for each mutation, written in its transaction; none after
      a rollback; a socket message after a change, if the feature sends one
- [ ] A job's test calls its exported function directly

## Step 8: SDK (`packages/tereo-sdk/`), if consumers need it

- [ ] Types and a client method; event types; message types and room helpers for sockets
- [ ] Unit tests, and type tests (`*.test-d.ts`) pinning the new public types
- [ ] README examples for the new method (`npm run readme:check` type-checks and runs them)
- [ ] `npm run pack:check`: exports and declared dependencies still match the build
- [ ] Breaking change → `major` version plan

## Step 9: UI (`packages/tereo-ui/`), if the repo has one

Follow the `ui` skill.

- [ ] A feature folder (`src/features/<feature>/`) with its `api/`, `components/`, `hooks/` and
      `index.ts`; its page in `src/app/routes/`. No import from another feature
- [ ] Built from `@kosmeo-ui/react`; a missing primitive goes upstream, not a one-off here
- [ ] Gated on the permission the API requires; the API's 403 still handled
- [ ] Live updates through the one socket hook in `lib/realtime.ts`, invalidating the feature's
      queries
- [ ] A Playwright test in `packages/tereo-e2e` for the feature's main flow

## Step 10: Documentation

Follow the `docs` skill.

- [ ] `docs/<area>.md`: what the feature does, its rules, routes and permissions, side effects,
      jobs
- [ ] `docs/configuration.md` and `.env.example` for every new env variable; the chart's
      `values.yaml` if a deploy must set it
- [ ] `docs/errors.md` for every new error code
- [ ] Root `README.md` _Current state_ and `CLAUDE.md` if layout or conventions changed

## Step 11: Finalize

- [ ] `npm run format`, `npm run sort-imports`, `npm run lint`, `npm run check`
- [ ] `npm run test:unit` plus the feature's own `int` files (the full suite runs in CI)
- [ ] `npm run openapi:check` if the spec changed
- [ ] `npm run version-plan` for every released package the feature changed; breaking = `major`
- [ ] Open the PR and fill it with the `pr-description` skill
