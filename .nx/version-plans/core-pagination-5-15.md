---
core: major
---

List pagination follows standard 5.15. Breaking:

- **Cursors are version 3.** A cursor is bound to the request's filters (every query parameter but `limit`, `cursor`, `sort`, `sortDir` and `includeTotal`) besides its list and sort, and read under other filters it is `400 invalid_cursor`. Cursors minted before the upgrade are refused: a client part-way through a list starts it again.
- **Every list's `limit` defaults to 50 and is at most 200.** Bucket, object, version, permission, share and entity-history lists allowed up to 1000 (shares 500), and the webhook lists defaulted to 25 (at most 100). A `limit` over 200 is now `400`.
- **Group lists** (`/v1/admin/groups`, its members, its SCIM skipped members) take `sort` and `sortDir` and signed cursors; groups default to `createdAt` newest first (they were in id order), members and skipped members to `addedAt` / `skippedAt`. The skipped-members list no longer accepts a raw row id as its cursor.

Added: every list response has `prevCursor` beside `nextCursor` (null on the first page), which reads the page before; the object prefix listing pages forward only and always answers `prevCursor: null`. `GET /v1/admin/users`, `/v1/admin/roles` and `/v1/admin/groups` take `includeTotal=true`, which adds `total`; other lists refuse it.
