---
core: minor
---

New `WEBSOCKET_MAX_CONNECTIONS` (default 10000, sockets across all users on one process) and `WEBSOCKET_MAX_CONNECTIONS_PER_USER` (default 20, until now fixed); a handshake past either is refused with `too_many_connections`. A request whose query string is over 64 KiB is `414 uri_too_long`, as an over-long path (8 KiB) already was. The seven Postgres enum types that kept their Prisma names are renamed to snake_case in place (`audit.action`, `files.bucket_policy`, `notifications.notification_*`, `webhooks.webhook_*_status`; migration `snake_case_enum_types`), so raw SQL that casts to them by name must use the new names. A malformed stored idempotency value for an emitted event answers `409 idempotency_key_in_progress` until the key expires, instead of a 500.
