---
core: patch
"@tereo-io/sdk": patch
"@tereo-io/mcp": patch
"@tereo-io/react": patch
---

Tereo 1.0.0.

The same code as 1.0.0-rc.1 (core) and 1.0.0-rc.0 (`@tereo-io/sdk`, `@tereo-io/mcp`, `@tereo-io/react`), which ran in production for the one-week hold with no changes needed. From this release the public contract is frozen except for additions: the `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands, the provisioning schema and the packages' exports. Anything removed or tightened needs a new major, after a deprecation window of at least 6 months ([docs/stability.md](https://github.com/vivo-us/tereo/blob/master/docs/stability.md)).

Upgrade from 1.0.0-rc.x needs no migrations or config changes. Upgrade from 0.10.0 as described for 1.0.0-rc.0.
