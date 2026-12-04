---
"@tereo-io/mcp": patch
---

Trailing slashes on `publicUrl`'s path and on core's URL are trimmed without a regular expression, which took quadratic time on a long run of slashes.
