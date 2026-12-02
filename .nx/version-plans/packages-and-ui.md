---
"@tereo-io/sdk": minor
"@tereo-io/mcp": patch
"@tereo-io/react": minor
core: patch
---

The npm packages ship only their built code (no `src/`, tests or source maps) and declare `engines.node >=22`. Packages their types need are peer dependencies rather than dependencies: the SDK's `ioredis` (required) and `express` (optional), and mcp's `zod` (required) and `ioredis` (optional). The SDK adds `@tereo-io/sdk/testing`, whose `startFakeCore()` stands in for core in tests and examples (`ioredis-mock` is its optional peer), and logs through `pino-pretty` as a stream outside production. `@tereo-io/react` sends a `reconnected` event when the events socket comes back after a network drop (not after core closes it for an expired token) and refetches every active query. Every README example runs. The admin UI refuses routes under `/scim`, uses `react-router`, and keeps its test helpers in `src/testing/`.
