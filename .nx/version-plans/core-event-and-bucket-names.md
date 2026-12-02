---
core: major
---

Core's webhook event types move under `tereo` and its buckets under `tereo-`: `auth.` → `tereo.auth.`, `file-service.` → `tereo.files.`, `webhook.` → `tereo.webhooks.`, `core.` → `tereo.`, `notification.` → `tereo.notifications.` (the rest of each name is unchanged, so `file-service.object.created` becomes `tereo.files.object.created`); `auth-service-user-photos` → `tereo-user-photos` and `auth-service-branding` → `tereo-branding`. The full event table is in `docs/renamed-event-types.md`. This also renames the event types the permission rename's notes above call `auth.role.*` and `auth.permission.*`.

- Webhook payloads' `eventType` and the `X-Webhook-Event` header carry the new names from the upgrade on. Update consumers that switch on event type before upgrading.
- Subscriptions, pending deliveries and events waiting in the outbox move to the new names automatically. Past deliveries keep the name they were sent under; retrying one sends it under its new name.
- A provisioning document whose webhook names an old core event type fails at start, naming the replacement: update documents before upgrading.
- There is no alias: subscribing to, emitting or provisioning a webhook on an old name fails, naming the replacement.
- Bucket objects keep their ids and nothing moves on disk. Presigned URLs minted for the two core buckets before the upgrade stop working.
- Only `tereo` and `admin` are reserved namespaces now: `auth`, `file-service`, `webhook`, `users` and core's other former prefixes are free for app services. The migration refuses to run while an app service's event type is already named `tereo.…` or a live bucket outside core is named `tereo-…`.
- During a rolling upgrade, events emitted by replicas still on the previous release are not delivered, and such a replica may recreate an `auth-service-*` bucket, which retires a day later.
