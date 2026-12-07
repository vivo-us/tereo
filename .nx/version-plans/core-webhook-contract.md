---
core: major
---

Webhook statuses are lowercase: an endpoint is `active`, `paused` or `disabled`, and a delivery is `pending`, `success` or `failed`, in the API, in events and in `filter[status]` (the uppercase values are refused). Existing audit entries keep the uppercase values they were written with. `filter[archived]` is removed from the webhook endpoint list; use `includeArchived=true`, as the other lists do. The pre-0.9 event and permission names are no longer translated or explained, retried old deliveries are sent as stored, provisioning no longer warns about renamed permissions, and the `pendingCleanup` field is removed. Upgrade through 0.9.x first.
