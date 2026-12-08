---
"@tereo-io/mcp": major
---

Breaking: the package requires `@tereo-io/sdk` `^0.7.0`. The SDK's `AuthContext`, which tool handlers read as `ctx.auth` (`ToolContext` and `InstructionsContext`), no longer has `oauthClientId`; read `clientId`.
