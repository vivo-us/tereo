-- CreateEnum
CREATE TYPE "auth"."organization_invite_status" AS ENUM ('pending', 'accepted', 'declined', 'revoked', 'expired', 'replaced');

-- CreateTable
CREATE TABLE "auth"."organization_invites" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "role" "auth"."org_member_role" NOT NULL,
    "emailed" BOOLEAN NOT NULL,
    "invited_by" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "status" "auth"."organization_invite_status" NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responded_at" TIMESTAMP(3),
    "accepted_user_id" UUID,

    CONSTRAINT "organization_invites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organization_invites_token_hash_key" ON "auth"."organization_invites"("token_hash");

-- CreateIndex
CREATE INDEX "organization_invites_organization_id_created_at_idx" ON "auth"."organization_invites"("organization_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "organization_invites_status_expires_at_idx" ON "auth"."organization_invites"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "auth"."organization_invites" ADD CONSTRAINT "organization_invites_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "auth"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."organization_invites" ADD CONSTRAINT "organization_invites_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."organization_invites" ADD CONSTRAINT "organization_invites_accepted_user_id_fkey" FOREIGN KEY ("accepted_user_id") REFERENCES "auth"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One pending invite per organization and address, ignoring case.
CREATE UNIQUE INDEX "organization_invites_pending_email_key"
  ON "auth"."organization_invites" ("organization_id", lower("email"))
  WHERE "status" = 'pending';

-- accepted_user_id is set exactly when the invite is accepted.
ALTER TABLE "auth"."organization_invites"
  ADD CONSTRAINT "organization_invites_accepted_user_check"
  CHECK (("status" = 'accepted') = ("accepted_user_id" IS NOT NULL));
