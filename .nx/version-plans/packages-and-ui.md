---
"@tereo-io/sdk": minor
"@tereo-io/mcp": patch
"@tereo-io/react": minor
core: patch
---

The npm packages ship only their built code (no `src/`, tests or source maps) and declare `engines.node >=22`; types-only dependencies move to `devDependencies` (`ioredis` in the SDK and mcp, `zod` in mcp, which you still pass in). The SDK adds `@tereo-io/sdk/testing`, whose `startFakeCore()` stands in for core in tests and examples (`ioredis-mock` is its optional peer), and logs through `pino-pretty` as a stream outside production. `@tereo-io/react` sends a `reconnected` event when the events socket comes back after a drop and refetches every active query. Every README example runs. The admin UI refuses routes under `/scim`, uses `react-router`, and keeps its test helpers in `src/testing/`.
