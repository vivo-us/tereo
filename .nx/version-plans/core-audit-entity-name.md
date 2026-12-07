---
core: patch
---

Audit entries hold object keys up to 1024 characters. Uploading a file whose key was longer than 500 characters failed with a 500 (#71).
