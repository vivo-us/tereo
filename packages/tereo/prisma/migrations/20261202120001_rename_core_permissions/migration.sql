-- Core's permissions become `tereo.<area>.<level>` (src/definitions/renamedPermissions.ts).
-- Rows are renamed in place, so role_permissions, which references permission
-- ids, and every role assignment keep their grants, and registerCore() finds
-- every new name already present.

-- `tereo` was not reserved before this release: refuse to rename over a
-- service or permission that already uses it.
DO $$
DECLARE
  clash text;
BEGIN
  SELECT string_agg(s."namespace", ', ') INTO clash
  FROM "core"."services" AS s
  WHERE s."id" <> '00000000-0000-7000-8000-000000000002'
    AND (s."namespace" = 'tereo' OR s."namespace" LIKE 'tereo-%');
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'Core now reserves the namespace "tereo", which these services use: %. Change their namespace before upgrading.', clash;
  END IF;

  SELECT string_agg(p."name", ', ') INTO clash
  FROM "auth"."permissions" AS p
  WHERE p."service_id" <> '00000000-0000-7000-8000-000000000002'
    AND (p."name" = 'tereo' OR p."name" LIKE 'tereo.%');
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'Core now reserves the namespace "tereo", which these permissions use: %. Rename them before upgrading.', clash;
  END IF;
END $$;

CREATE TEMPORARY TABLE "renamed_permissions" ("old_name" text PRIMARY KEY, "new_name" text NOT NULL);

INSERT INTO "renamed_permissions" ("old_name", "new_name") VALUES
  ('admin', 'tereo.admin'),
  ('users.read', 'tereo.users.read'),
  ('users.write', 'tereo.users.write'),
  ('users.delete', 'tereo.users.delete'),
  ('users.guests.read', 'tereo.users.guests.read'),
  ('users.guests.write', 'tereo.users.guests.write'),
  ('users.reports.write', 'tereo.users.reports.write'),
  ('roles.read', 'tereo.roles.read'),
  ('roles.write', 'tereo.roles.write'),
  ('roles.archive', 'tereo.roles.archive'),
  ('roles.delete', 'tereo.roles.delete'),
  ('permissions.read', 'tereo.permissions.read'),
  ('clients.read', 'tereo.clients.read'),
  ('clients.write', 'tereo.clients.write'),
  ('clients.delete', 'tereo.clients.delete'),
  ('clients.admin', 'tereo.clients.admin'),
  ('settings.read', 'tereo.settings.read'),
  ('settings.write', 'tereo.settings.write'),
  ('organizations.read', 'tereo.organizations.read'),
  ('organizations.write', 'tereo.organizations.write'),
  ('organizations.archive', 'tereo.organizations.archive'),
  ('organizations.support-access', 'tereo.organizations.support.write'),
  ('identity-providers.read', 'tereo.identity-providers.read'),
  ('identity-providers.write', 'tereo.identity-providers.write'),
  ('groups.read', 'tereo.groups.read'),
  ('groups.write', 'tereo.groups.write'),
  ('groups.archive', 'tereo.groups.archive'),
  ('groups.admin', 'tereo.groups.admin'),
  ('services.read', 'tereo.services.read'),
  ('services.write', 'tereo.services.write'),
  ('services.approve', 'tereo.services.access.write'),
  ('integrations.read', 'tereo.integrations.read'),
  ('integrations.write', 'tereo.integrations.write'),
  ('integrations.admin', 'tereo.integrations.admin'),
  ('branding.read', 'tereo.branding.read'),
  ('branding.write', 'tereo.branding.write'),
  ('branding.admin', 'tereo.branding.admin'),
  ('file-service.admin', 'tereo.files.admin'),
  ('file-service.buckets.read', 'tereo.files.buckets.read'),
  ('file-service.buckets.write', 'tereo.files.buckets.write'),
  ('file-service.buckets.delete', 'tereo.files.buckets.delete'),
  ('file-service.buckets.admin', 'tereo.files.buckets.admin'),
  ('file-service.objects.read', 'tereo.files.objects.read'),
  ('file-service.objects.write', 'tereo.files.objects.write'),
  ('file-service.objects.delete', 'tereo.files.objects.delete'),
  ('file-service.objects.admin', 'tereo.files.objects.admin'),
  ('file-service.permissions.read', 'tereo.files.permissions.read'),
  ('file-service.permissions.write', 'tereo.files.permissions.write'),
  ('file-service.permissions.delete', 'tereo.files.permissions.delete'),
  ('file-service.permissions.admin', 'tereo.files.permissions.admin'),
  ('file-service.shares.read', 'tereo.files.shares.read'),
  ('file-service.shares.write', 'tereo.files.shares.write'),
  ('file-service.shares.delete', 'tereo.files.shares.delete'),
  ('file-service.shares.admin', 'tereo.files.shares.admin'),
  ('webhooks.admin', 'tereo.webhooks.admin'),
  ('webhooks.read', 'tereo.webhooks.read'),
  ('webhooks.write', 'tereo.webhooks.write'),
  ('webhooks.archive', 'tereo.webhooks.archive'),
  ('webhooks.delete', 'tereo.webhooks.delete'),
  ('webhooks.emit', 'tereo.webhooks.events.write'),
  ('webhooks.event-types.read', 'tereo.webhooks.event-types.read'),
  ('audit-logs.admin', 'tereo.audit.admin'),
  ('audit-logs.read', 'tereo.audit.read'),
  ('audit-logs.write', 'tereo.audit.write'),
  ('audit-logs.delete', 'tereo.audit.delete'),
  ('notifications.send', 'tereo.notifications.write'),
  ('notifications.read', 'tereo.notifications.deliveries.read'),
  ('notifications.admin', 'tereo.notifications.admin');

-- Only core's own rows: an app service's permission is never touched.
UPDATE "auth"."permissions" AS p
SET "name" = r."new_name", "updated_at" = now()
FROM "renamed_permissions" AS r
WHERE p."name" = r."old_name"
  AND p."service_id" = '00000000-0000-7000-8000-000000000002';

-- Each event type stores the permission that reads it, core's and app
-- services' alike.
UPDATE "webhooks"."event_types" AS e
SET "read_permission" = r."new_name"
FROM "renamed_permissions" AS r
WHERE e."read_permission" = r."old_name";

-- A notification sent with a delegated token stores that token's ceiling by
-- name, and the delivery worker checks attachments against it on every
-- attempt. Ceilings also hold the `<area>.admin` bounds core's scopes use,
-- which are not permissions of their own.
INSERT INTO "renamed_permissions" ("old_name", "new_name") VALUES
  ('users.admin', 'tereo.users.admin'),
  ('roles.admin', 'tereo.roles.admin'),
  ('permissions.admin', 'tereo.permissions.admin'),
  ('settings.admin', 'tereo.settings.admin'),
  ('organizations.admin', 'tereo.organizations.admin'),
  ('services.admin', 'tereo.services.admin');

UPDATE "notifications"."notifications" AS n
SET "sender_access" = jsonb_set(
  n."sender_access",
  '{ceiling}',
  (
    SELECT coalesce(jsonb_agg(coalesce(r."new_name", c."value") ORDER BY c."ord"), '[]'::jsonb)
    FROM jsonb_array_elements_text(n."sender_access" -> 'ceiling') WITH ORDINALITY AS c("value", "ord")
    LEFT JOIN "renamed_permissions" AS r ON r."old_name" = c."value"
  )
)
WHERE jsonb_typeof(n."sender_access" -> 'ceiling') = 'array';

DROP TABLE "renamed_permissions";
