# Stability

From 1.0, Tereo's public contract is frozen except for additions. This page says what is public,
what may change, how things are deprecated and removed, which versions are supported, and how CI
holds the line.

## The rule

Within `/v1` and each package's 1.x, **additions are allowed and nothing else is.**

Allowed in a minor release:

- new routes, new optional request fields and query parameters
- new response fields
- new enum values in responses, events and claims
- new event types
- new optional env vars and Helm values whose defaults keep today's behaviour
- new error codes for new conditions

Not allowed without `/v2` (or a new major for a package):

- removing or renaming a route, field, query parameter, event type or env var
- changing a field's type or meaning
- making an optional request field required, or narrowing what it accepts
- removing an enum value
- changing a status code or error code for an existing condition
- changing a default so that existing deployments behave differently

Examples: adding `GET /v1/files/{id}/versions` is fine; renaming a response field `createdBy` to
`author` is not. A new optional `?status=` filter is fine; a stricter length limit on an existing
body field is not. A new `webhook.paused` event type is fine; so is a new property on an existing
event payload, including one that is always present, because consumers read what they know and
ignore the rest. Removing a payload property or changing its type is not.

**Consumers must ignore fields and enum values they do not know.** The SDK's schemas strip unknown
keys; clients written against the HTTP API should do the same.

**Behaviour that changes what existing users experience is opt-in and off by default** (stricter
passwords, required email verification, and the like).

## What is public

- The HTTP API under `/v1`, including `/v1/admin/**`, which the admin UI calls. There is no internal
  carve-out.
- `/oauth/**`, `/.well-known/**` and `/scim/**`: frozen as built. They follow their RFCs and are
  not versioned by path.
- The shapes and status semantics of `/health/**`.
- `@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react`: semver from 1.0.
- Provisioning documents (the JSON schema).
- Webhook and event payloads, event type names, and websocket messages
  (`@tereo-io/sdk/realtime`).
- Access and ID token claims, and userinfo.
- Env vars (`packages/tereo/src/env.ts`), Helm chart values, and CLI commands
  (`npm run cli -- <command>`).

## What is private

These may change in any release: the database schema and migrations (core migrates itself),
internal modules, the admin UI's own code and routes, log lines, and metric names that are not
documented.

## Deprecation and removal

- The clock starts when the replacement (a `/v2` route, a renamed env var or event) ships in a
  release. From that release the old item is marked deprecated, so consumers see the warning for
  the whole window:
  - `Deprecation` and `Sunset` response headers on deprecated routes (RFC 9745, RFC 8594)
  - `deprecated: true` in the OpenAPI
  - a start-up warning in the log for a deprecated env var
  - a CHANGELOG entry
- A deprecated item is removed no earlier than 6 months after its replacement shipped, and only in
  a **core major** (2.0, 3.0, ...), because removal breaks callers. Removals are batched into those
  majors.
- `@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react` follow the same windows and remove things
  only in their own majors.

## Security fixes

Security fixes go to the latest 1.x minor of each package, and the image and chart with it. While a
deprecated item still exists, the fix covers it. See [SECURITY.md](../SECURITY.md).

## Supported runtimes

What the repository builds on and tests against:

| Runtime    | Version                                                                           |
| ---------- | --------------------------------------------------------------------------------- |
| Node.js    | 26 (`.nvmrc`; the image builds on `node:26-alpine`)                               |
| PostgreSQL | 18 (`docker-compose.yml`, CI)                                                     |
| Redis      | 7 (`docker-compose.yml`)                                                          |
| Helm       | 4.2 (CI lints the chart with v4.2.0); the chart declares no `kubeVersion` minimum |

A minimum rises in a minor release only when the old version has reached its upstream end of life,
and the release notes say so.

## How CI enforces it

- **Against the last release: `npm run contracts:check`.** One command, run by CI (and locally), compares
  the working tree with the newest `tereo@*` tag (`-- --base <tag>` picks another). `/v1` API and
  provisioning schema: it reads `openapi/bundled-openapi.yaml` and `provisioning.schema.json` from the tag and
  compares them using [oasdiff](https://github.com/oasdiff/oasdiff) (a pinned release, checksum-verified),
  failing on any breaking change: a removed path, operation, response status or response field, a changed
  type, a new required request field or parameter, a removed enum value, a tightened input limit.
  Additions pass, and so do new enum values in responses (a warning; `-- --verbose` lists the warnings).
  The provisioning schema is compared as the request body of one operation. oasdiff does not look at
  webhooks, so the script turns each webhook into a path whose response is the payload, and a removed or
  retyped payload property is caught like a response property. `openapi/oasdiff-severity.txt` sets which
  changes are errors.
- **Responses match the spec.** The int suite records every JSON response and checks it against the
  bundled OpenAPI at teardown (`src/tests/support/pure/openapiConformance.ts`), so the compared spec
  is true as well as stable.
- **Other contracts.** `contracts/v<N>/` holds generated files for the major the core ships as: env vars
  (names and whether each is required), event type names and socket refusal codes, CLI command names and
  Helm values keys (`env.json`, `events.json`, `cli.json`, `helm-values.json`). The check compares
  the current ones with the newest `contracts/v<M>/` at the tag: a removed env var, a new required one, an
  optional one made required, a removed event type, refusal, command or Helm key is a break. A tag with no
  `contracts/` (0.10.0) has nothing to compare, so those four are skipped.
- **How a major is declared.** A break fails CI unless an unreleased version plan in `.nx/version-plans/`
  bumps `core` (or `tereo`) by `major` or `premajor`, and that plan makes a later major than the base tag's;
  the breaks are then printed as warnings naming the plan. The next major is the current `packages/tereo`
  version's major plus one when such a plan exists (`major` from `1.0.0-rc.0` finishes 1.0.0), else the
  current major.
- **Generated files.** `npm run contracts:generate -w tereo` writes `contracts/v<next>/`; nobody edits
  them. CI regenerates them into a temporary directory and fails on a difference or a missing directory,
  so a pending major plan needs its `contracts/v<N>/` committed. Older majors are immutable: every
  `contracts/v<k>/` below the next must equal the tag's copy, and a `contracts/v<k>` above the next (left
  from a dropped major plan) fails.
- **Packages.** The SDK, mcp and react are held by their type tests and semver review, with a
  version plan on every change.

**Review only.** No test catches these, so a reviewer must: changing the status code or error
`code` of an existing condition, changing what a field or route means, changing a default, making
an env var effectively required through a production-only refinement (the generated file records
required-ness only as the schema states it), a Helm key that a template stops reading (the
generated file lists `values.yaml` keys, not their use), and the exported API of the SDK, mcp and react
(type tests catch some of it; semver review does the rest).

## Upgrading to 1.0

The database schema and its migrations stay private (see above). The migrate step (compose
`migrate`, the Helm hook) runs the migrations as it does for any release; there is nothing extra to
run for 1.0. Upgrade from 0.10.0; coming from an older release, read the upgrade checklist in 0.10.0's
release notes first. Moving a database back to 0.x is not supported.
