---
"@tereo-io/sdk": major
---

Core pages a user's groups, a user's reports and a group's roles like its other lists. Breaking for direct callers of the request functions (`requests` from `@tereo-io/sdk/handler`):

- **`requests.auth.listUserGroups` and `requests.auth.listUserReports` return one page.** Their queries take `sort`, `sortDir`, `cursor` and `limit` (1 to 200, default 50), and `UserGroupsResult` and `UserReportsResult` carry `hasMore`, `limit` and a `nextCursor` and `prevCursor` that may be set. Follow `nextCursor` for the rest.

Unchanged for the clients: `core.auth.listUserGroups` and `core.auth.listUserReports` read every page and return the whole list, reports still ordered by depth, then email. `listGroupRoles` reads every page too, and returns the complete set with the group's `version` for `setGroupRoles`; when the group changes between pages it reads them again (4 attempts, then it throws a `RequestError`). `PaginatedGroupRoles`, one page of a group's roles, is exported.
