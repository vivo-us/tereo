---
core: premajor
"@tereo-io/sdk": premajor
"@tereo-io/mcp": premajor
"@tereo-io/react": premajor
---

First release candidate for 1.0.

The `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands and the provisioning schema are frozen: from 1.0 they change by addition only, held by CI and described in `docs/stability.md`, with a deprecation window of at least 6 months before anything is removed in a major. Every JSON response in the test suite is now checked against the OpenAPI.

The 36 migrations of 0.x are replaced by one baseline, `20261208000000_baseline_1_0`. Upgrade to 0.10.0 first; the migrate image then moves the database onto the baseline with `adopt-baseline`, which checks the schema and refuses one that is not what 0.10.0 leaves. `--dry-run` shows what it would do.

`@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react` go to 1.0 with core and follow semver from here.
