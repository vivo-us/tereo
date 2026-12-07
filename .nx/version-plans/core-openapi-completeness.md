---
core: patch
---

The OpenAPI spec documents the codes and statuses the API already returns: the shared error responses no longer claim a single `error` code, every non-protocol operation (and `GET /oauth/upstream/providers`) lists `414`, every non-protocol operation with a body lists `413`, and `422`, `412` and `400` are listed where they occur. `GET /oauth/upstream/providers` errors carry `request_id`.
