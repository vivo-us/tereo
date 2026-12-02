---
core: major
---

Idempotency keys, ETags and required `If-Match` (vivo-coding-standards 5.13, 5.15). Breaking:

- **Updates require `If-Match`.** A resource's `GET` returns an `ETag`; every `PATCH`, and every `PUT` on a resource or one of its sub-collections (a role's permissions, a user's roles, an integration's audiences …), must send it as `If-Match`. Without it the update is `428 precondition_required`; with one that is no longer current, `412 precondition_failed`. `*` matches whatever version is current. Of two updates sent with the same ETag, one succeeds and the other gets `412`. Object uploads keep their optional content `If-Match`; SCIM is unchanged.
- **Idempotency codes are the standard's.** A key reused with another request is `409 idempotency_key_reused` (was `422 idempotency_key_conflict`), and one still running `409 idempotency_key_in_progress` (was `idempotency_request_in_progress`), on uploads, audit writes, event emits and notifications too. A replay carries `Idempotent-Replayed: true` (was `Idempotency-Replay` on uploads).
- **Idempotency keys reset at the upgrade.** Stored results move to a new `core.idempotency_records` table; a retry of a request sent before the upgrade runs again.

Added: every signed-in `POST` takes an optional `Idempotency-Key`. Every error body of core's own API documents `request_id`, and every operation its required permission as a `BearerAuth` scope and a **Required permissions** block. OAuth, OIDC and SCIM endpoints keep their RFC shapes.
