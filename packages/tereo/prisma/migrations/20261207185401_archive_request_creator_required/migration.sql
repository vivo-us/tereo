/*
  Warnings:

  - Made the column `created_by_user_id` on table `archive_requests` required. Rows with no creator are given the system user first.

*/
-- Archives created before the creator was recorded have none; core owns them.
UPDATE "files"."archive_requests" SET "created_by_user_id" = '00000000-0000-7000-8000-000000000001' WHERE "created_by_user_id" IS NULL;

-- AlterTable
ALTER TABLE "files"."archive_requests" ALTER COLUMN "created_by_user_id" SET NOT NULL;
