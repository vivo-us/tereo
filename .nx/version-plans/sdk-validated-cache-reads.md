---
"@tereo-io/sdk": patch
---

Entries read from the Redis caches (introspection, users, organizations, buckets, object metadata) and file-invalidation messages are checked before use; a malformed one is a cache miss, fetched from core again, not a thrown error or a wrong value.
