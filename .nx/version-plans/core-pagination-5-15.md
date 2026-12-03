---
core: major
---

List pagination follows standard 5.15. Breaking:

- **Cursors are version 3.** A cursor is bound to the request's filters (every query parameter but `limit`, `cursor`, `sort`, `sortDir` and `includeTotal`) besides its list and sort, and read under other filters it is `400 invalid_cursor`. Cursors minted before the upgrade are refused: a client part-way through a list starts it again.
- **Every list's `limit` defaults to 50 and is at most 200.** Bucket, object, version, permission, share and entity-history lists allowed up to 1000 (shares 500), and the webhook lists defaulted to 25 (at most 100). A `limit` over 200 is now `400`.
- **A user's groups and reports and a group's roles are paged.** `GET /v1/admin/users/:id/groups`, `GET /v1/admin/users/:id/reports` and `GET /v1/admin/groups/:id/roles` returned every row, without a bound; they now answer a page like every other list, 50 rows unless `limit` says otherwise. A client that read `data` alone must follow `nextCursor`. A user's groups sort by `createdAt` (default, oldest first) or `name` (they were ordered by id); reports by `email` (default) or `depth` (they were ordered by depth, then email), with `transitive` bound to the cursor; a group's roles by `name`. Every page of a group's roles carries the group's `ETag`: an editor that reads every page checks each page's against the first's and reads again when the group changed in between, as the admin UI does. Every page of reports still reads the whole tree, so one past 10,000 users or 64 levels is `422 reports_limit_exceeded` on any page.
- **Group lists** (`/v1/admin/groups`, its members, its SCIM skipped members) take `sort` and `sortDir` and signed cursors; they default to `createdAt` / `addedAt` / `skippedAt`, oldest first, the order they had. The skipped-members list no longer accepts a raw row id as its cursor.

Added: every list response has `prevCursor` beside `nextCursor` (null on the first page), which reads the page before; the object prefix listing pages forward only and always answers `prevCursor: null`. `GET /v1/admin/users`, `/v1/admin/roles` and `/v1/admin/groups` take `includeTotal=true`, which adds `total`; other lists refuse it.
