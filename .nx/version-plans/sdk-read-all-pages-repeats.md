---
"@tereo-io/sdk": patch
---

The auth client's `listUserGroups` and `listUserReports`, and `listGroupRoles`, which read every page, drop a row whose `id` they already read: a row whose sort value changes while the list is read can come back on a later page (standard 5.15).
