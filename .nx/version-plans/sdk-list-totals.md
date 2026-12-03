---
"@tereo-io/sdk": minor
---

Every list request takes `includeTotal` and its page carries `total` when asked: the rows the filters match across every page. The pages are typed as `ListPage<T>` (`{ data, hasMore, limit, nextCursor, prevCursor, total? }`) and their options extend `ListQuery` (`limit`, `cursor`, `sortDir`, `includeTotal`); both are exported. `AuditLogServiceClient.query` and `getByEntity`, and `GuestsClient`'s list, take `includeTotal` too.
