---
"@tereo-io/react": patch
---

A refresh that loses a race to another app sharing the same core (core answers `invalid_grant`, "refresh_token is being processed") is retried once after 300 ms instead of signing the tab out.
