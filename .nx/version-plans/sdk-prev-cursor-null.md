---
"@tereo-io/sdk": patch
---

List requests answer `prevCursor: null` when core leaves `prevCursor` out (a core older than it), as their types say, rather than `undefined`.
