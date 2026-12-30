---
core: patch
---

A dialog opened from a list row in the admin UI keeps to the record it was opened for. If the list reloaded while the dialog was open, it could switch to another record, and confirming deleted, archived or revoked that one.
