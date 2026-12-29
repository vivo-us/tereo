-- AlterTable
ALTER TABLE "auth"."oauth_clients" ADD COLUMN     "wildcard_redirect_uris" BOOLEAN NOT NULL DEFAULT false;
