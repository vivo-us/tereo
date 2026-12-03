---
"@tereo-io/sdk": patch
"@tereo-io/mcp": patch
"@tereo-io/react": patch
---

The published types import `express` and `react` types, so `@types/express` (optional in the SDK, like `express`) and `@types/react` are now declared as peer dependencies. The SDK's `@types/node` is `^22`, matching `engines`.
