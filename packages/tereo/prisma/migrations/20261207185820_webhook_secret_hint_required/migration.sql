/*
  Warnings:

  - Made the column `signing_secret_hint` on table `webhook_endpoints` required. Rows with a NULL hint get '' first; the real hint is filled only when the secret is next resealed (on start for a plaintext or old-KEK secret, or on use), else it stays empty.

*/
-- Backfill
UPDATE "webhooks"."webhook_endpoints" SET "signing_secret_hint" = '' WHERE "signing_secret_hint" IS NULL;

-- AlterTable
ALTER TABLE "webhooks"."webhook_endpoints" ALTER COLUMN "signing_secret_hint" SET NOT NULL;
