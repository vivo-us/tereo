-- CreateEnum
CREATE TYPE "auth"."device_status" AS ENUM ('active', 'reenrolment_required', 'revoked');

-- CreateEnum
CREATE TYPE "auth"."device_owner_type" AS ENUM ('user', 'organization');

-- CreateEnum
CREATE TYPE "auth"."device_authorization_status" AS ENUM ('pending', 'approved', 'denied', 'issued');

-- AlterEnum
ALTER TYPE "auth"."user_type" ADD VALUE 'device';

-- AlterTable
ALTER TABLE "core"."services" ADD COLUMN     "device_client_id" VARCHAR(64),
ADD COLUMN     "device_policy" JSONB;

-- CreateTable
CREATE TABLE "auth"."devices" (
    "id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "owner_type" "auth"."device_owner_type" NOT NULL,
    "owner_user_id" UUID,
    "enrolled_by_user_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "software_id" VARCHAR(255),
    "software_version" VARCHAR(64),
    "status" "auth"."device_status" NOT NULL DEFAULT 'active',
    "status_reason" VARCHAR(16),
    "keys" JSONB NOT NULL DEFAULT '[]',
    "registration_token_hash" VARCHAR(128),
    "previous_token_hash" VARCHAR(128),
    "superseded_token_hash" VARCHAR(128),
    "last_seen_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."device_authorizations" (
    "id" UUID NOT NULL,
    "device_code_hash" VARCHAR(128) NOT NULL,
    "user_code_hash" VARCHAR(128) NOT NULL,
    "service_id" UUID NOT NULL,
    "jkt" VARCHAR(64) NOT NULL,
    "device_name" VARCHAR(100),
    "device_description" VARCHAR(500),
    "software_id" VARCHAR(255),
    "software_version" VARCHAR(64),
    "device_id" UUID,
    "ip_address" VARCHAR(64),
    "status" "auth"."device_authorization_status" NOT NULL DEFAULT 'pending',
    "organization_id" UUID,
    "owner_type" "auth"."device_owner_type",
    "owner_user_id" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMP(3),
    "poll_interval_secs" INTEGER NOT NULL DEFAULT 5,
    "last_polled_at" TIMESTAMP(3),
    "initial_token_hash" VARCHAR(128),
    "initial_token_expires_at" TIMESTAMP(3),
    "initial_token_used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_user_id_key" ON "auth"."devices"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_client_id_key" ON "auth"."devices"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "devices_registration_token_hash_key" ON "auth"."devices"("registration_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "devices_previous_token_hash_key" ON "auth"."devices"("previous_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "devices_superseded_token_hash_key" ON "auth"."devices"("superseded_token_hash");

-- CreateIndex
CREATE INDEX "devices_organization_id_created_at_id_idx" ON "auth"."devices"("organization_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "devices_owner_user_id_created_at_id_idx" ON "auth"."devices"("owner_user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "devices_service_id_status_last_seen_at_idx" ON "auth"."devices"("service_id", "status", "last_seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_authorizations_device_code_hash_key" ON "auth"."device_authorizations"("device_code_hash");

-- CreateIndex
CREATE UNIQUE INDEX "device_authorizations_user_code_hash_key" ON "auth"."device_authorizations"("user_code_hash");

-- CreateIndex
CREATE UNIQUE INDEX "device_authorizations_initial_token_hash_key" ON "auth"."device_authorizations"("initial_token_hash");

-- CreateIndex
CREATE INDEX "device_authorizations_expires_at_idx" ON "auth"."device_authorizations"("expires_at");

-- CreateIndex
CREATE INDEX "device_authorizations_device_id_idx" ON "auth"."device_authorizations"("device_id");

-- CreateIndex
CREATE UNIQUE INDEX "services_device_client_id_key" ON "core"."services"("device_client_id");

-- AddForeignKey
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "core"."services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "auth"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "auth"."oauth_clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_enrolled_by_user_id_fkey" FOREIGN KEY ("enrolled_by_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."device_authorizations" ADD CONSTRAINT "device_authorizations_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "core"."services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."device_authorizations" ADD CONSTRAINT "device_authorizations_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "auth"."devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."device_authorizations" ADD CONSTRAINT "device_authorizations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "auth"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."device_authorizations" ADD CONSTRAINT "device_authorizations_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."device_authorizations" ADD CONSTRAINT "device_authorizations_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A device is owned by a user exactly when owner_user_id is set.
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_owner_user_matches_type" CHECK (("owner_type" = 'user') = ("owner_user_id" IS NOT NULL));

-- The same for the owner an approval chose.
ALTER TABLE "auth"."device_authorizations" ADD CONSTRAINT "device_authorizations_owner_user_matches_type" CHECK ("owner_type" IS NULL OR (("owner_type" = 'user') = ("owner_user_id" IS NOT NULL)));

-- A reason for every status but active, from a fixed set.
ALTER TABLE "auth"."devices" ADD CONSTRAINT "devices_status_reason" CHECK ((("status" = 'active') = ("status_reason" IS NULL)) AND ("status_reason" IS NULL OR "status_reason" IN ('moved', 'idle', 'admin', 'owner', 'self')));

