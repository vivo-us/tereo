---
core: major
---

Unknown body fields and query parameters are refused with `400 invalid_request`, one issue per unknown name ("Unknown field", "Unknown query parameter"), instead of being ignored. Inputs kept only for older callers are refused too: `userType` on user create, `organizationId: null` on group create (omit it for a global group), and the old bare list parameters (`organizationId`, `definitionSource` and `q` on the group list, `search` on the account organization list, `channel` on the notification connection list; use `filter[...]`). In an audit entry's `changes`, each value must now be exactly `{ old, new }`; other keys in it are refused.
