// Files that still reach Prisma outside utils/db/ (a value import of the
// client, `$transaction`, raw SQL, or a model call on `tx`, `prisma` or
// `client`), each tagged with the commit of PR 8 (#80) that moves it behind
// `db`: 8f auth. The boundary
// test fails on an unlisted file that reaches Prisma and on a listed one that
// no longer does; 8f empties the list and deletes this file.
export const DB_BOUNDARY_ALLOWLIST: Record<string, "8f"> = {
  // 8f
  "jobs/brandingReconcile.ts": "8f",
  "jobs/providerDeactivationSessionSweep.ts": "8f",
  "utils/adminGuard.ts": "8f",
  "utils/auth.ts": "8f",
  "utils/authorization.ts": "8f",
  "utils/branding/expiry.ts": "8f",
  "utils/branding/resolve.ts": "8f",
  "utils/branding/storage.ts": "8f",
  "utils/branding/write.ts": "8f",
  "utils/clients.ts": "8f",
  "utils/firstFactor.ts": "8f",
  "utils/groups.ts": "8f",
  "utils/guests.ts": "8f",
  "utils/identityProviders/clientSecret.ts": "8f",
  "utils/identityProviders/resolve.ts": "8f",
  "utils/integrations.ts": "8f",
  "utils/loginClient.ts": "8f",
  "utils/orgRoleAuth.ts": "8f",
  "utils/passwordAttempts.ts": "8f",
  "utils/passwordReset.ts": "8f",
  "utils/rateLimitOverride.ts": "8f",
  "utils/reportsTo.ts": "8f",
  "utils/scim/groups.ts": "8f",
  "utils/scim/users.ts": "8f",
  "utils/sessions.ts": "8f",
  "utils/totpAttempts.ts": "8f",
  "utils/userLifecycle.ts": "8f",
  "utils/userLinks.ts": "8f",
  "utils/users.ts": "8f",
};
