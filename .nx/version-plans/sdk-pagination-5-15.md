---
"@tereo-io/sdk": minor
---

List pages carry `prevCursor` beside `nextCursor` (null on the first page; always null for `queryByEntityOrMetadata`, which merges two lists and pages forward only). `listGroups` takes `sort`, `sortDir` and `includeTotal`, and its page has `total` when asked; `listGroupMembers` takes `sort` and `sortDir`. List limits are documented as 1 to 200.
