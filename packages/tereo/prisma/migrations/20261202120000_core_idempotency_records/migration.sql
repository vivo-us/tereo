-- Idempotency keys now cover every authenticated POST, not only file uploads,
-- so their records move to `core`. Keys stored before this migration are not
-- carried over: a retry of a request sent before the upgrade runs again.
-- `response_body` is null for a route whose success response holds a secret:
-- only the claim and the request's hash are kept.

-- DropForeignKey
ALTER TABLE "files"."idempotency_records" DROP CONSTRAINT "idempotency_records_created_by_fkey";

-- DropTable
DROP TABLE "files"."idempotency_records";

-- CreateTable
CREATE TABLE "core"."idempotency_records" (
    "id" BIGSERIAL NOT NULL,
    "scope" VARCHAR(128) NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "response_status" INTEGER NOT NULL,
    "response_body" JSONB,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idempotency_records_expires_at_idx" ON "core"."idempotency_records"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_scope_key_key" ON "core"."idempotency_records"("scope", "key");

-- AddForeignKey
ALTER TABLE "core"."idempotency_records" ADD CONSTRAINT "idempotency_records_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
