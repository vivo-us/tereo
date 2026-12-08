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

No outside tool; these are plain tests in `packages/tereo`:

- **`/v1` API.** `openapi/frozen/v1.yaml` is a snapshot of the bundled OpenAPI.
  `src/tests/conventions/frozenOpenapi.unit.test.ts` fails on a removed path, operation, response
  status or response property, a changed property type, a new required request property or
  parameter, a removed enum value, a tightened input limit, and a removed or retyped webhook
  payload property. Additions pass.
- **Responses match the spec.** The int suite records every JSON response and checks it against the
  bundled OpenAPI at teardown (`src/tests/support/pure/openapiConformance.ts`), so the frozen spec
  is true as well as stable.
- **Other contracts.** `contracts/v1/` holds snapshots of the env vars (names and whether each is
  required), event type names, CLI command names, Helm values keys and the provisioning schema
  (`env.json`, `events.json`, `cli.json`, `helm-values.json`, `provisioning.schema.json`).
  `src/tests/conventions/frozenContracts.unit.test.ts` compares them the same way.
- **Updating a snapshot.** After an addition has been reviewed, run
  `npm run contracts:freeze -w tereo` and commit the diff, so later changes are held to the larger
  contract. Never run it to make a removal or a tightening pass.
- **Packages.** The SDK, mcp and react are held by their type tests and semver review, with a
  version plan on every change.

**Review only.** No test catches these, so a reviewer must: changing the status code or error
`code` of an existing condition, changing what a field or route means, changing a default, making
an env var effectively required through a production-only refinement (the snapshot records
required-ness only as the schema states it), a Helm key that a template stops reading (the
snapshot lists `values.yaml` keys, not their use), and the exported API of the SDK, mcp and react
(type tests catch some of it; semver review does the rest).

## Upgrading to 1.0

Only a 0.10.0 database can upgrade to 1.0; go to 0.10.0 first. The 1.0 baseline is the schema 0.10.0
leaves, and the 36 migrations of 0.x are replaced by one, `20261208000000_baseline_1_0`. The migrate
step (compose `migrate`, the Helm hook) runs the adopt step itself, before `prisma migrate deploy`
(`docker/migrate-and-seed.sh`): it rewrites the migration bookkeeping to the baseline and touches no
table or data. It refuses unless every old migration is recorded and the schema is what 0.10.0
leaves (NOT NULL is compared by column, so the server's version does not matter). On a fresh or
already-adopted database it does nothing. Moving a database back to 0.x is not supported.

To run or dry-run it by hand against an install, use the migrate image, which needs only
`DATABASE_URL` (its working directory is the package, so the path is relative):

```sh
docker run --rm -e DATABASE_URL=postgresql://... \
  ghcr.io/vivo-us/tereo-migrate:<version> node dist/scripts/adoptBaseline.js --dry-run
```

Drop `--dry-run` to apply it. In a source checkout with core's env, the same step is
`npm run cli -- adopt-baseline [--dry-run]`.

`adopt-baseline` is removed in 2.0. A future major may squash migrations again; if it does, it
will ship a one-time script like this one and say so in its upgrade notes.
