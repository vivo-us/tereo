---
"@tereo-io/sdk": patch
---

Trailing slashes on `url` / `CORE_URL` are trimmed without a regular expression, which took quadratic time on a long run of slashes.
