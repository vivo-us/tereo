-- Core's buckets move under `tereo` (src/definitions/renamedEventTypes.ts), and
-- core's namespace becomes `tereo`. Buckets are renamed in place: objects keep
-- their bucket id, and blobs are stored by content hash, so nothing on disk
-- moves.

-- Refuse to rename onto a live bucket outside core that already has the name.
DO $$
DECLARE
  clash text;
BEGIN
  SELECT string_agg(b."name", ', ') INTO clash
  FROM "files"."buckets" AS b
  WHERE b."deleted_at" IS NULL
    AND (b."service_id" IS NULL OR b."service_id" <> '00000000-0000-7000-8000-000000000002')
    AND b."name" LIKE 'tereo-%';
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'Core now names its buckets under "tereo-", which these buckets use: %. Rename or delete them before upgrading.', clash;
  END IF;
END $$;

CREATE TEMPORARY TABLE "renamed_buckets" ("old_name" text PRIMARY KEY, "new_name" text NOT NULL);

INSERT INTO "renamed_buckets" ("old_name", "new_name") VALUES
  ('auth-service-user-photos', 'tereo-user-photos'),
  ('auth-service-branding', 'tereo-branding');

UPDATE "files"."buckets" AS b
SET "name" = r."new_name", "updated_at" = now()
FROM "renamed_buckets" AS r
WHERE b."name" = r."old_name"
  AND b."deleted_at" IS NULL
  AND b."service_id" = '00000000-0000-7000-8000-000000000002';

DROP TABLE "renamed_buckets";

UPDATE "core"."services"
SET "namespace" = 'tereo', "updated_at" = now()
WHERE "id" = '00000000-0000-7000-8000-000000000002';
