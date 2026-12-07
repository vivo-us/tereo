/*
  Warnings:

  - Made the column `signing_secret_hint` on table `webhook_endpoints` required. Rows with a NULL hint get '' first; the reseal on next use fills the real hint.

*/
-- Backfill
UPDATE "webhooks"."webhook_endpoints" SET "signing_secret_hint" = '' WHERE "signing_secret_hint" IS NULL;

-- AlterTable
ALTER TABLE "webhooks"."webhook_endpoints" ALTER COLUMN "signing_secret_hint" SET NOT NULL;
