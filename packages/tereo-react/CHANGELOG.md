## 1.0.1 (2026-12-29)

This was a version bump only for @tereo-io/react to align it with other projects, there were no code changes.

# 1.0.0 (2026-12-15)

### 🩹 Fixes

- Tereo 1.0.0. ([#120](https://github.com/vivo-us/tereo/pull/120))

  The same code as 1.0.0-rc.1 (core) and 1.0.0-rc.0 (`@tereo-io/sdk`, `@tereo-io/mcp`, `@tereo-io/react`), which ran in production for the one-week hold with no changes needed. From this release the public contract is frozen except for additions: the `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands, the provisioning schema and the packages' exports. Anything removed or tightened needs a new major, after a deprecation window of at least 6 months ([docs/stability.md](https://github.com/vivo-us/tereo/blob/master/docs/stability.md)).

  Upgrade from 1.0.0-rc.x needs no migrations or config changes. Upgrade from 0.10.0 as described for 1.0.0-rc.0.

### ❤️ Thank You

- Aaron Leman

## 1.0.0-rc.0 (2026-12-08)

### ⚠️  Breaking Changes

- First release candidate for 1.0. ([#111](https://github.com/vivo-us/tereo/pull/111))

  The `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands and the provisioning schema are frozen: from 1.0 they change by addition only, held by CI (`npm run contracts:check` against the last release: oasdiff for the API and provisioning schema, generated `contracts/v1/` files for the rest; a break needs a major version plan) and described in `docs/stability.md`, with a deprecation window of at least 6 months before anything is removed in a major. Every JSON response in the test suite is now checked against the OpenAPI.

  Upgrade from 0.10.0 (read its upgrade checklist first if coming from older); migrations run in the migrate step as usual.

  `@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react` go to 1.0 with core and follow semver from here.

### ❤️ Thank You

- Aaron Leman

## 0.3.0 (2026-12-08)

### 🩹 Fixes

- A refresh that loses a race to another app sharing the same core (core answers `invalid_grant`, "refresh_token is being processed") is retried once after 300 ms instead of signing the tab out. ([#109](https://github.com/vivo-us/tereo/pull/109), [#68](https://github.com/vivo-us/tereo/issues/68), [#69](https://github.com/vivo-us/tereo/issues/69), [#71](https://github.com/vivo-us/tereo/issues/71), [#72](https://github.com/vivo-us/tereo/issues/72), [#73](https://github.com/vivo-us/tereo/issues/73), [#74](https://github.com/vivo-us/tereo/issues/74), [#104](https://github.com/vivo-us/tereo/issues/104))

### ⚠️  Breaking Changes

- Breaking: the package requires `@tereo-io/sdk` `^0.7.0`. ([#109](https://github.com/vivo-us/tereo/pull/109), [#68](https://github.com/vivo-us/tereo/issues/68), [#69](https://github.com/vivo-us/tereo/issues/69), [#71](https://github.com/vivo-us/tereo/issues/71), [#72](https://github.com/vivo-us/tereo/issues/72), [#73](https://github.com/vivo-us/tereo/issues/73), [#74](https://github.com/vivo-us/tereo/issues/74), [#104](https://github.com/vivo-us/tereo/issues/104))

### ❤️ Thank You

- Aaron Leman

## 0.2.2 (2026-12-04)

This was a version bump only for @tereo-io/react to align it with other projects, there were no code changes.

## 0.2.1 (2026-12-03)

### 🩹 Fixes

- Signing out navigates once. Clearing the tokens made the provider redirect a now session-less page to the signed-out path while the sign-out was navigating too; the two navigations raced and could leave a blank page, or replace core's sign-out confirmation page. The provider and `endLocalSession` now stand down while a sign-out in the page is under way. ([#96](https://github.com/vivo-us/tereo/pull/96))

### ❤️ Thank You

- Aaron Leman

## 0.2.0 (2026-12-03)

### 🚀 Features

- Runtime and deployment. ([#87](https://github.com/vivo-us/tereo/pull/87))

  - **Helm chart (breaking values).** In the default `mode: split`, core runs as two Deployments, `api` (`ROLE=api`) and `worker` (`ROLE=worker`, health on port 4002), 2 replicas each, with preferred pod anti-affinity on `kubernetes.io/hostname` (`affinity` replaces it) and a PodDisruptionBudget (`podDisruptionBudget.minAvailable: 1`) for each Deployment of more than one pod. `replicaCount`, `resources` and `preStopSleepSeconds` moved under `api` (`worker.resources` defaults to `api.resources`); `worker.enabled` is gone, and each `replicaCount` must be at least 1. Old values fail rendering with the new key's name. The files volume defaults to `ReadWriteMany`, and rendering fails if a `ReadWriteOnce` claim would be mounted by more than one pod (an existing claim keeps its access modes). `mode: single` runs one `ROLE=all` pod instead, with no worker Deployment, PodDisruptionBudget or anti-affinity, for a `ReadWriteOnce` volume. Probes: startup and liveness `/health/live`, readiness `/health/ready`.
  - **Migrate image (breaking for custom deploys).** Migrations and the seed run from `ghcr.io/vivo-us/tereo-migrate` (same tags as the app image); the app image no longer carries the Prisma CLI or `migrate-and-seed.sh`. Jobs or compose files that ran `./migrate-and-seed.sh` in the app image must switch to the migrate image.
  - **Health.** New `GET /health/live`. `/health/ready` is unchanged (core listens only once start-up has finished). The image's `HEALTHCHECK` uses `/health/ready`.
  - **Errors.** Every error body of core's own API carries `request_id`, the same as `X-Request-ID`. OAuth/OIDC and SCIM error bodies keep their RFC shape. A statement past `DB_STATEMENT_TIMEOUT_MS` (default 30 s) answers `503 query_timeout`. `docs/errors.md` lists every code under its status.
  - **Timeouts.** Postgres `statement_timeout` on every connection (`DB_STATEMENT_TIMEOUT_MS`); every Redis command times out after `REDIS_COMMAND_TIMEOUT_MS` (2 s) except BullMQ workers and subscribers.
  - **Body limits.** The webhooks API's JSON and form bodies drop from 1mb to 100kb, except `/v1/webhooks/events` (10mb), and audit entries from 1mb to 256kb, except `/v1/audit/entries/batch` (10mb). Unchanged: notifications 10mb; files 1mb (5mb for creating an archive and completing a multipart upload); SCIM 1mb; `/oauth`, `/.well-known`, `/v1/account`, `/v1/admin`, `/v1/setup`, password reset and setup and email verification 10kb. Over the limit is `413 payload_too_large`; file uploads keep their own limits.
  - **Websockets.** WebSocket transport only (no long polling, no sticky sessions). A refused handshake's `connect_error` message is a snake_case code (`unauthorized`, `invalid_token`, `too_many_connections`, ...). A change writes its messages to the outbox in its own transaction; once it commits, the worker sends them (within about a quarter of a second), and nothing is sent for a change that rolled back. API pods never emit. Sticky-session ingress annotations are no longer needed.
  - **`@tereo-io/sdk`** exports `@tereo-io/sdk/realtime`: the socket path, events and payloads, room names and refusal codes. Core depends on it.
  - **`@tereo-io/react`** connects over WebSocket only, takes the refusal codes from the SDK (and still understands older cores' messages), and has `@tereo-io/sdk` as a peer dependency.

- The npm packages ship only their built code (no `src/`, tests or source maps) and declare `engines.node >=22`. Packages their types need are peer dependencies rather than dependencies: the SDK's `ioredis` (required) and `express` (optional), and mcp's `zod` (required) and `ioredis` (optional). The SDK adds `@tereo-io/sdk/testing`, whose `startFakeCore()` stands in for core in tests and examples (`ioredis-mock` is its optional peer), and logs through `pino-pretty` as a stream outside production. `@tereo-io/react` sends a `reconnected` event when the events socket comes back after a network drop (not after core closes it for an expired token) and refetches every active query. Every README example runs. The admin UI refuses routes under `/scim`, uses `react-router`, and keeps its test helpers in `src/testing/`. ([#85](https://github.com/vivo-us/tereo/pull/85))
- `hasPermission` treats `tereo.admin`, the superuser's name from tereo 0.9.0 on, as covering every permission, as well as `admin`, its name before. Take this release before upgrading core to 0.9.0, so a `tereo.admin` holder keeps every permission in your service. ([#88](https://github.com/vivo-us/tereo/pull/88))

### 🩹 Fixes

- Repository tooling only: formatting, `import type` for type-only imports in the SDK's source, and READMEs that say the packages run on Node 22 or later and are tested on 26. No change to the published API. ([#83](https://github.com/vivo-us/tereo/pull/83))
- The published types import `express` and `react` types, so `@types/express` (optional in the SDK, like `express`) and `@types/react` are now declared as peer dependencies. The SDK's `@types/node` is `^22`, matching `engines`. ([#93](https://github.com/vivo-us/tereo/pull/93))
- Signing out no longer races core's session-revoked event: the events socket could deliver it before end-session answered, aborting end-session (so the SSO session survived) and leaving a blank page. `endLocalSession` now does nothing while a sign-out is under way in the page. ([#95](https://github.com/vivo-us/tereo/pull/95))
- VIVO is now the copyright holder in `NOTICE` and the `author` of every package. `tereo` and `tereo-ui` declare `"license": "Apache-2.0"`. `.env.example` lists every variable core reads, and `configuration.md` explains `SERVICE_NAME` and `SIGNING_KEYS`. No code or API changes. ([#82](https://github.com/vivo-us/tereo/pull/82))

### ⚠️  Breaking Changes

- Breaking: `@tereo-io/sdk` is now a required peer dependency, and live events are WebSocket-only. ([#93](https://github.com/vivo-us/tereo/pull/93))

### ❤️ Thank You

- Aaron Leman

## 0.1.2 (2026-11-30)

### 🩹 Fixes

- The repository moved to `github.com/vivo-us/tereo`. The packages' `repository`, `homepage` and `bugs` links point there, and core's image and Helm chart are published as `ghcr.io/vivo-us/tereo` and `oci://ghcr.io/vivo-us/charts/tereo` from this release on; releases up to 0.8.3 stay at `ghcr.io/tereo-io/tereo` and `oci://ghcr.io/tereo-io/charts/tereo`. Package names do not change. ([#77](https://github.com/vivo-us/tereo/pull/77))

### ❤️ Thank You

- Aaron Leman

## 0.1.1 (2026-11-16)

### 🚀 Features

- First release: `TereoAuthProvider`, `useAuth`, `useApi`, `usePublicApi` and `useCompleteSignIn` give a React app sign-in through Tereo, a session shared by tabs, an API client that renews its token, permission checks and live updates from core's socket. ([#62](https://github.com/tereo-io/tereo/pull/62))

### ❤️ Thank You

- Aaron Leman