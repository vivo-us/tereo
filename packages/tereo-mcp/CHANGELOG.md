## 1.0.1 (2026-12-29)

This was a version bump only for @tereo-io/mcp to align it with other projects, there were no code changes.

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

## 0.4.0 (2026-12-08)

### ⚠️  Breaking Changes

- Breaking: the package requires `@tereo-io/sdk` `^0.7.0`. The SDK's `AuthContext`, which tool handlers read as `ctx.auth` (`ToolContext` and `InstructionsContext`), no longer has `oauthClientId`; read `clientId`. ([#109](https://github.com/vivo-us/tereo/pull/109), [#68](https://github.com/vivo-us/tereo/issues/68), [#69](https://github.com/vivo-us/tereo/issues/69), [#71](https://github.com/vivo-us/tereo/issues/71), [#72](https://github.com/vivo-us/tereo/issues/72), [#73](https://github.com/vivo-us/tereo/issues/73), [#74](https://github.com/vivo-us/tereo/issues/74), [#104](https://github.com/vivo-us/tereo/issues/104))

### ❤️ Thank You

- Aaron Leman

## 0.3.1 (2026-12-04)

### 🩹 Fixes

- Trailing slashes on `publicUrl`'s path and on core's URL are trimmed without a regular expression, which took quadratic time on a long run of slashes. ([#105](https://github.com/vivo-us/tereo/pull/105))

### ❤️ Thank You

- Aaron Leman

## 0.3.0 (2026-12-03)

### 🩹 Fixes

- The npm packages ship only their built code (no `src/`, tests or source maps) and declare `engines.node >=22`. Packages their types need are peer dependencies rather than dependencies: the SDK's `ioredis` (required) and `express` (optional), and mcp's `zod` (required) and `ioredis` (optional). The SDK adds `@tereo-io/sdk/testing`, whose `startFakeCore()` stands in for core in tests and examples (`ioredis-mock` is its optional peer), and logs through `pino-pretty` as a stream outside production. `@tereo-io/react` sends a `reconnected` event when the events socket comes back after a network drop (not after core closes it for an expired token) and refetches every active query. Every README example runs. The admin UI refuses routes under `/scim`, uses `react-router`, and keeps its test helpers in `src/testing/`. ([#85](https://github.com/vivo-us/tereo/pull/85))
- Repository tooling only: formatting, `import type` for type-only imports in the SDK's source, and READMEs that say the packages run on Node 22 or later and are tested on 26. No change to the published API. ([#83](https://github.com/vivo-us/tereo/pull/83))
- The published types import `express` and `react` types, so `@types/express` (optional in the SDK, like `express`) and `@types/react` are now declared as peer dependencies. The SDK's `@types/node` is `^22`, matching `engines`. ([#93](https://github.com/vivo-us/tereo/pull/93))
- VIVO is now the copyright holder in `NOTICE` and the `author` of every package. `tereo` and `tereo-ui` declare `"license": "Apache-2.0"`. `.env.example` lists every variable core reads, and `configuration.md` explains `SERVICE_NAME` and `SIGNING_KEYS`. No code or API changes. ([#82](https://github.com/vivo-us/tereo/pull/82))

### ⚠️  Breaking Changes

- Breaking: `zod` is now a required peer dependency, and the package requires `@tereo-io/sdk` `^0.6.0`. ([#93](https://github.com/vivo-us/tereo/pull/93))

### ❤️ Thank You

- Aaron Leman

## 0.2.2 (2026-11-30)

### 🩹 Fixes

- The repository moved to `github.com/vivo-us/tereo`. The packages' `repository`, `homepage` and `bugs` links point there, and core's image and Helm chart are published as `ghcr.io/vivo-us/tereo` and `oci://ghcr.io/vivo-us/charts/tereo` from this release on; releases up to 0.8.3 stay at `ghcr.io/tereo-io/tereo` and `oci://ghcr.io/tereo-io/charts/tereo`. Package names do not change. ([#77](https://github.com/vivo-us/tereo/pull/77))

### 🧱 Updated Dependencies

- Updated @tereo-io/sdk to 0.5.5

### ❤️ Thank You

- Aaron Leman

## 0.2.1 (2026-11-20)

### 🧱 Updated Dependencies

- Updated @tereo-io/sdk to 0.5.4

## 0.2.0 (2026-11-18)

### ⚠️  Breaking Changes

- `instructions` may be a function of the caller, resources are served with `mcp.resource()`, and a tool can link to a `ui://` resource (MCP Apps) with `ui`. ([#64](https://github.com/tereo-io/tereo/pull/64))

### ❤️ Thank You

- Aaron Leman

## 0.1.2 (2026-11-16)

### 🧱 Updated Dependencies

- Updated @tereo-io/sdk to 0.5.3

## 0.1.1 (2026-11-13)

### 🚀 Features

- `hostHeaderValidation(allowedHostnames)` and `originValidation(allowedOrigins)`, exported from `@tereo-io/mcp`, are Express middleware for an app that mounts `router()`: the Host and Origin checks `listen` applies, compared by hostname as the MCP SDK does. `hostHeaderValidation` takes hostnames (`mcp.example.com`); `originValidation` takes the origins `createTereoMcp`'s `allowedOrigins` takes (`https://app.example.com`), hostnames, or `<scheme>://*` for a non-web scheme. An entry of any other shape (a URL as a hostname, a port, a path, `https://*`) throws when the middleware is made. Given the hostname of `publicUrl` and the same `allowedOrigins`, they refuse what `listen` does. With them the app no longer imports `@modelcontextprotocol/express`, whose `req.auth` declaration replaces `@tereo-io/sdk`'s `AuthContext` in the app's types. The README says what to do in an app that imports that package anyway (read Tereo's context with `core.auth.validateUser(req)`), and to mount `router()` ahead of an app-wide `core.auth.requireAuth`. ([#59](https://github.com/tereo-io/tereo/pull/59))

### 🩹 Fixes

- Without `coreUrl`, the start check fetches core's authorization-server metadata from the URL the given `CoreClient` was created with (`core.url`), and only then from `CORE_URL`, so a service that configures its core client from its own settings no longer has to pass `coreUrl` too. Where `createCoreClient({ url })` and `CORE_URL` differ, the metadata now comes from the client's URL, not from `CORE_URL`. This release's `@tereo-io/sdk` peer range requires the SDK release that adds `core.url`; a core client without it (from an older SDK) still falls back to `CORE_URL`. ([#59](https://github.com/tereo-io/tereo/pull/59))
- The README and `ToolContext.signal` now say what a client's cancel does on each protocol era: on a 2026-era connection it aborts `ctx.signal`; on a 2025-era (legacy) connection the `notifications/cancelled` it sends cannot reach the running call, which runs on until it ends or reaches its deadline. A disconnect aborts the signal on both. ([#59](https://github.com/tereo-io/tereo/pull/59))

### 🧱 Updated Dependencies

- Updated @tereo-io/sdk to 0.5.2

### ❤️ Thank You

- Aaron Leman

## 0.1.0 (2026-11-13)

### ⚠️  Breaking Changes

- First release of `@tereo-io/mcp`: define MCP tools, name the Tereo permission each needs, and serve them to clients that sign in through Tereo. ([#55](https://github.com/tereo-io/tereo/pull/55))

### 🧱 Updated Dependencies

- Updated @tereo-io/sdk to 0.5.1

### ❤️ Thank You

- Aaron Leman