-- Core's webhook event types move under `tereo`
-- (src/definitions/renamedEventTypes.ts). `event_type` is the key that delivery
-- history references from every `webhook_deliveries` partition, so each type is
-- copied to its new name and the old row retired rather than renamed: history
-- keeps the name it was sent under. Subscriptions, pending deliveries and
-- undispatched outbox rows move to the new names, so nothing waiting is lost.

-- `tereo` was not reserved for event types before this release: refuse to copy
-- onto a name an app service already uses.
DO $$
DECLARE
  clash text;
BEGIN
  SELECT string_agg(e."event_type", ', ') INTO clash
  FROM "webhooks"."event_types" AS e
  WHERE e."service_id" <> '00000000-0000-7000-8000-000000000002'
    AND (e."event_type" = 'tereo' OR e."event_type" LIKE 'tereo.%');
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'Core now names its event types under "tereo", which these app event types use: %. Rename them before upgrading.', clash;
  END IF;
END $$;

CREATE TEMPORARY TABLE "renamed_event_types" ("old_name" text PRIMARY KEY, "new_name" text NOT NULL);

INSERT INTO "renamed_event_types" ("old_name", "new_name") VALUES
  ('auth.organization.created', 'tereo.auth.organization.created'),
  ('auth.organization.updated', 'tereo.auth.organization.updated'),
  ('auth.organization.archived', 'tereo.auth.organization.archived'),
  ('auth.organization.restored', 'tereo.auth.organization.restored'),
  ('auth.organization.member-added', 'tereo.auth.organization.member-added'),
  ('auth.organization.member-updated', 'tereo.auth.organization.member-updated'),
  ('auth.organization.member-removed', 'tereo.auth.organization.member-removed'),
  ('auth.organization.member-roles-changed', 'tereo.auth.organization.member-roles-changed'),
  ('auth.organization.support-access', 'tereo.auth.organization.support-access'),
  ('auth.user.created', 'tereo.auth.user.created'),
  ('auth.user.updated', 'tereo.auth.user.updated'),
  ('auth.user.rate-limit-changed', 'tereo.auth.user.rate-limit-changed'),
  ('auth.user.roles-changed', 'tereo.auth.user.roles-changed'),
  ('auth.user.reports-to-changed', 'tereo.auth.user.reports-to-changed'),
  ('auth.user.password-changed', 'tereo.auth.user.password-changed'),
  ('auth.user.sessions-revoked', 'tereo.auth.user.sessions-revoked'),
  ('auth.user.recovery-codes-regenerated', 'tereo.auth.user.recovery-codes-regenerated'),
  ('auth.user.totp-enabled', 'tereo.auth.user.totp-enabled'),
  ('auth.user.totp-disabled', 'tereo.auth.user.totp-disabled'),
  ('auth.user.totp-reset', 'tereo.auth.user.totp-reset'),
  ('auth.group.created', 'tereo.auth.group.created'),
  ('auth.group.updated', 'tereo.auth.group.updated'),
  ('auth.group.archived', 'tereo.auth.group.archived'),
  ('auth.group.restored', 'tereo.auth.group.restored'),
  ('auth.group.members-added', 'tereo.auth.group.members-added'),
  ('auth.group.members-removed', 'tereo.auth.group.members-removed'),
  ('auth.group.roles-changed', 'tereo.auth.group.roles-changed'),
  ('auth.role.created', 'tereo.auth.role.created'),
  ('auth.role.updated', 'tereo.auth.role.updated'),
  ('auth.role.archived', 'tereo.auth.role.archived'),
  ('auth.role.restored', 'tereo.auth.role.restored'),
  ('auth.role.deleted', 'tereo.auth.role.deleted'),
  ('auth.role.permissions-changed', 'tereo.auth.role.permissions-changed'),
  ('auth.role.user-removed', 'tereo.auth.role.user-removed'),
  ('auth.client.created', 'tereo.auth.client.created'),
  ('auth.client.updated', 'tereo.auth.client.updated'),
  ('auth.client.deleted', 'tereo.auth.client.deleted'),
  ('auth.client.secret-regenerated', 'tereo.auth.client.secret-regenerated'),
  ('auth.settings.updated', 'tereo.auth.settings.updated'),
  ('auth.identity-provider.created', 'tereo.auth.identity-provider.created'),
  ('auth.identity-provider.updated', 'tereo.auth.identity-provider.updated'),
  ('auth.identity-provider.deactivated', 'tereo.auth.identity-provider.deactivated'),
  ('auth.identity-provider.activated', 'tereo.auth.identity-provider.activated'),
  ('auth.user.identity-linked', 'tereo.auth.user.identity-linked'),
  ('auth.user.identity-unlinked', 'tereo.auth.user.identity-unlinked'),
  ('auth.identity-provider.domain-created', 'tereo.auth.identity-provider.domain-created'),
  ('auth.identity-provider.domain-updated', 'tereo.auth.identity-provider.domain-updated'),
  ('auth.identity-provider.domain-deleted', 'tereo.auth.identity-provider.domain-deleted'),
  ('auth.user.identity-invite-created', 'tereo.auth.user.identity-invite-created'),
  ('auth.user.identity-invite-withdrawn', 'tereo.auth.user.identity-invite-withdrawn'),
  ('auth.guest.invited', 'tereo.auth.guest.invited'),
  ('auth.guest.extended', 'tereo.auth.guest.extended'),
  ('auth.guest.promoted', 'tereo.auth.guest.promoted'),
  ('auth.user.password-setup-link-issued', 'tereo.auth.user.password-setup-link-issued'),
  ('auth.user.password-set', 'tereo.auth.user.password-set'),
  ('auth.user.password-reset-requested', 'tereo.auth.user.password-reset-requested'),
  ('auth.user.email-verification-sent', 'tereo.auth.user.email-verification-sent'),
  ('auth.user.email-verified', 'tereo.auth.user.email-verified'),
  ('auth.role.guest-assignable-changed', 'tereo.auth.role.guest-assignable-changed'),
  ('auth.branding.updated', 'tereo.auth.branding.updated'),
  ('auth.branding.deleted', 'tereo.auth.branding.deleted'),
  ('auth.branding.grant-added', 'tereo.auth.branding.grant-added'),
  ('auth.branding.grant-revoked', 'tereo.auth.branding.grant-revoked'),
  ('file-service.bucket.created', 'tereo.files.bucket.created'),
  ('file-service.bucket.updated', 'tereo.files.bucket.updated'),
  ('file-service.bucket.owner-changed', 'tereo.files.bucket.owner-changed'),
  ('file-service.bucket.deleted', 'tereo.files.bucket.deleted'),
  ('file-service.object.created', 'tereo.files.object.created'),
  ('file-service.object.updated', 'tereo.files.object.updated'),
  ('file-service.object.deleted', 'tereo.files.object.deleted'),
  ('file-service.objects.bulk-deleted', 'tereo.files.objects.bulk-deleted'),
  ('file-service.object.version.created', 'tereo.files.object.version.created'),
  ('file-service.object.version.restored', 'tereo.files.object.version.restored'),
  ('file-service.object.version.deleted', 'tereo.files.object.version.deleted'),
  ('file-service.objects.versions.purged', 'tereo.files.objects.versions.purged'),
  ('file-service.permission.granted', 'tereo.files.permission.granted'),
  ('file-service.permission.revoked', 'tereo.files.permission.revoked'),
  ('file-service.multipart.initiated', 'tereo.files.multipart.initiated'),
  ('file-service.multipart.completed', 'tereo.files.multipart.completed'),
  ('file-service.multipart.aborted', 'tereo.files.multipart.aborted'),
  ('file-service.lifecycle.policy.updated', 'tereo.files.lifecycle.policy.updated'),
  ('file-service.lifecycle.policy.deleted', 'tereo.files.lifecycle.policy.deleted'),
  ('file-service.lifecycle.policy.applied', 'tereo.files.lifecycle.policy.applied'),
  ('file-service.share.created', 'tereo.files.share.created'),
  ('file-service.share.updated', 'tereo.files.share.updated'),
  ('file-service.share.revoked', 'tereo.files.share.revoked'),
  ('file-service.share.accessed', 'tereo.files.share.accessed'),
  ('webhook.endpoint.created', 'tereo.webhooks.endpoint.created'),
  ('webhook.endpoint.updated', 'tereo.webhooks.endpoint.updated'),
  ('webhook.endpoint.archived', 'tereo.webhooks.endpoint.archived'),
  ('webhook.endpoint.restored', 'tereo.webhooks.endpoint.restored'),
  ('webhook.endpoint.deleted', 'tereo.webhooks.endpoint.deleted'),
  ('webhook.endpoint.secret-rotated', 'tereo.webhooks.endpoint.secret-rotated'),
  ('webhook.endpoint.previous-secret-revoked', 'tereo.webhooks.endpoint.previous-secret-revoked'),
  ('core.service.created', 'tereo.service.created'),
  ('core.service.updated', 'tereo.service.updated'),
  ('core.service.secret-regenerated', 'tereo.service.secret-regenerated'),
  ('core.service.previous-secret-revoked', 'tereo.service.previous-secret-revoked'),
  ('core.service.declared', 'tereo.service.declared'),
  ('core.service.access-approved', 'tereo.service.access-approved'),
  ('core.service.access-revoked', 'tereo.service.access-revoked'),
  ('core.integration.created', 'tereo.integration.created'),
  ('core.integration.updated', 'tereo.integration.updated'),
  ('core.integration.deactivated', 'tereo.integration.deactivated'),
  ('core.integration.secret-regenerated', 'tereo.integration.secret-regenerated'),
  ('core.integration.previous-secret-revoked', 'tereo.integration.previous-secret-revoked'),
  ('core.signing-key.rotated', 'tereo.signing-key.rotated'),
  ('notification.sent', 'tereo.notifications.sent'),
  ('notification.failed', 'tereo.notifications.failed'),
  ('notification.connection.created', 'tereo.notifications.connection.created'),
  ('notification.connection.updated', 'tereo.notifications.connection.updated'),
  ('notification.connection.deleted', 'tereo.notifications.connection.deleted'),
  ('webhook.test', 'tereo.webhooks.test');

INSERT INTO "webhooks"."event_types" ("event_type", "description", "source", "service_id", "read_permission", "created_at")
SELECT r."new_name", e."description", e."source", e."service_id", e."read_permission", now()
FROM "webhooks"."event_types" AS e
JOIN "renamed_event_types" AS r ON r."old_name" = e."event_type"
WHERE e."service_id" = '00000000-0000-7000-8000-000000000002'
ON CONFLICT ("event_type") DO NOTHING;

UPDATE "webhooks"."webhook_endpoint_event_types" AS s
SET "event_type" = r."new_name"
FROM "renamed_event_types" AS r, "webhooks"."event_types" AS e
WHERE s."event_type" = r."old_name"
  AND e."event_type" = r."old_name"
  AND e."service_id" = '00000000-0000-7000-8000-000000000002';

-- Deliveries not yet sent go out under the new name; finished ones keep theirs.
UPDATE "webhooks"."webhook_deliveries" AS d
SET "event_type" = r."new_name",
    "payload" = jsonb_set(d."payload", '{eventType}', to_jsonb(r."new_name"))
FROM "renamed_event_types" AS r, "webhooks"."event_types" AS e
WHERE d."status" = 'PENDING'
  AND d."event_type" = r."old_name"
  AND e."event_type" = r."old_name"
  AND e."service_id" = '00000000-0000-7000-8000-000000000002';

-- Events waiting in the outbox, dead letters included, so a retry fans out
-- under the new name.
UPDATE "core"."outbox" AS o
SET "payload" = jsonb_set(o."payload", '{eventType}', to_jsonb(r."new_name"))
FROM "renamed_event_types" AS r, "webhooks"."event_types" AS e
WHERE o."destination" = 'webhook'
  AND o."payload"->>'eventType' = r."old_name"
  AND e."event_type" = r."old_name"
  AND e."service_id" = '00000000-0000-7000-8000-000000000002';

UPDATE "webhooks"."event_types" AS e
SET "missing_since" = COALESCE(e."missing_since", now()),
    "retired_at" = COALESCE(e."retired_at", now())
FROM "renamed_event_types" AS r
WHERE e."event_type" = r."old_name"
  AND e."service_id" = '00000000-0000-7000-8000-000000000002';

DROP TABLE "renamed_event_types";
