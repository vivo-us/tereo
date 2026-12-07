/*
  Warnings:

  - You are about to drop the column `aad_bound` on the `multipart_parts` table. All the data in the column will be lost.

*/
-- Parts staged unbound (aad_bound = false) cannot be decrypted without the
-- legacy no-AAD path. Abort their uploads; the multipart sweep removes the
-- staged files of aborted uploads that still have part rows.
UPDATE "files"."multipart_uploads"
SET "aborted_at" = now()
WHERE "completed_at" IS NULL
  AND "aborted_at" IS NULL
  AND "id" IN (
    SELECT "upload_id" FROM "files"."multipart_parts" WHERE NOT "aad_bound"
  );

-- AlterTable
ALTER TABLE "files"."multipart_parts" DROP COLUMN "aad_bound";
