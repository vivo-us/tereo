---
core: major
---

Core's permissions are renamed to `tereo.<area>.<level>`, and the superuser `admin` is now `tereo.admin` (the `admin` role keeps its name). The full table is in `docs/registry.md` ("Renamed permissions"); `file-service.*` becomes `tereo.files.*`, `audit-logs.*` becomes `tereo.audit.*`, and the four actions that had no level are sub-areas now: `services.approve` → `tereo.services.access.write`, `webhooks.emit` → `tereo.webhooks.events.write`, `organizations.support-access` → `tereo.organizations.support.write`, `notifications.send` → `tereo.notifications.write` (with `notifications.read` → `tereo.notifications.deliveries.read`).

- The migration renames the rows in place, so every role, assignment and grant survives. It refuses to run while a service's namespace or permission already uses `tereo`.
- There is no alias: a provisioning document granting an old name fails validation, naming the replacement. Update provisioning documents before upgrading.
- Responses that list permissions use the new names: `/oauth/introspect` and `/oauth/userinfo` (`permissions`), `/v1/account/me`, the websocket permission push, and `auth.role.*` / `auth.permission.*` webhook payloads. Audit entries and past deliveries keep the names they were recorded with.
- `tereo` is now a reserved namespace; `permissions` and `audit-logs` are no longer reserved.
- Upgrade app services to `@tereo-io/sdk` and `@tereo-io/react` from this release first: older ones treat only `admin` as the superuser.
- During a rolling upgrade, replicas still on the previous release answer 403 on core routes until they are replaced. Rolling back past this release needs the names renamed back by hand.
