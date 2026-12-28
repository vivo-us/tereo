---
core: patch
---

The admin UI's Manage Roles dialog can no longer remove roles by accident. Save is disabled until the user's roles and the role list have loaded, and when the list fails to load or the viewer lacks `tereo.roles.read`; the dialog says which. Roles the user holds that are archived or inactive are shown locked and kept, where saving used to remove them.
