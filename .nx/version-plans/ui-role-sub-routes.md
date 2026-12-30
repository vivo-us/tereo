---
core: minor
---

In the admin UI, the users and groups holding a role have pages of their own, `/auth-admin/roles/:roleId/users` and `/groups`, linked under the role's header; the role's address shows its details and permissions. Deleting a role now waits until its holders are counted, and says so when they cannot be.
