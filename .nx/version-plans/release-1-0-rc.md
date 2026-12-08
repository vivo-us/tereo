---
core: premajor
"@tereo-io/sdk": premajor
"@tereo-io/mcp": premajor
"@tereo-io/react": premajor
---

First release candidate for 1.0.

The `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands and the provisioning schema are frozen: from 1.0 they change by addition only, held by CI (`npm run contracts:check` against the last release: oasdiff for the API and provisioning schema, generated `contracts/v1/` files for the rest; a break needs a major version plan) and described in `docs/stability.md`, with a deprecation window of at least 6 months before anything is removed in a major. Every JSON response in the test suite is now checked against the OpenAPI.

Upgrade from 0.10.0 (read its upgrade checklist first if coming from older); migrations run in the migrate step as usual.

`@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react` go to 1.0 with core and follow semver from here.
