-- The account's invite list and the replace-pending lookup match the stored
-- (normalised) address exactly; only pending invites are ever listed.
CREATE INDEX "organization_invites_pending_email_idx"
  ON "auth"."organization_invites" ("email")
  WHERE "status" = 'pending';
