---
core: patch
---

Blob files are deleted after the transaction that decided it commits, never inside it, so a future object-store backend makes no network call under an open transaction. Each write that creates a blob places it at a new location (`{hash}.{generation}`; existing blobs keep theirs), which is never reused, so a delete after commit cannot remove a re-upload of the same content. Disk reconciliation now also removes a file of a live hash that its row does not point at. `PROVISIONING_FILE` is read through the env schema, and the seed logs through Pino instead of the console; it no longer prints a JSON summary to stdout.
