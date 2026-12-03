import { ConflictError, NotFoundError, UnauthorizedError } from "./errors.js";
import { computeChanges, emitTx, logAuditTx } from "./outbox.js";
import { markEmailVerified } from "./userLinks.js";
import { withTransaction } from "./transaction.js";
import { formatUser } from "./transformers.js";
import { createHash, randomInt } from "crypto";
import { hashPassword } from "./crypto.js";
import { logger } from "./logger.js";
import db from "./db/index.js";
import env from "../env.js";
import {
  CORE_SERVICE_ID,
  DEFAULT_ORGANIZATION_ID,
} from "../definitions/index.js";

/**
 * First-boot setup. While no admin exists, every process start issues a
 * one-time token and prints it to the log; `POST /v1/setup` with a token creates
 * the first admin and names the default organization. Completing setup
 * deletes every outstanding token.
 */

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
// Crockford base32: no I, L, O or U, so a token read off a log survives
// transcription.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const GROUPS = 3;
const GROUP_LENGTH = 4;

/** Uppercase, drop separators, map the letters Crockford reads as digits. */
const normalizeToken = (token: string) =>
  token
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");

// Marks a token that came from SETUP_TOKEN: generated ones expire in a day.
const ENV_TOKEN_EXPIRY = new Date("9999-12-31T23:59:59Z");

const hashToken = (token: string) =>
  createHash("sha256").update(normalizeToken(token)).digest("hex");

export const isSetupComplete = (): Promise<boolean> =>
  db.setup.isSetupComplete();

/** A fresh setup token, valid for 24 hours. Expired ones are removed. */
export const issueSetupToken = async (): Promise<string> => {
  const token = Array.from({ length: GROUPS }, () =>
    Array.from(
      { length: GROUP_LENGTH },
      () => ALPHABET[randomInt(ALPHABET.length)]
    ).join("")
  ).join("-");
  await db.setup.removeTokensExpiringBy(new Date());
  await db.setup.createToken(
    hashToken(token),
    new Date(Date.now() + TOKEN_TTL_MS)
  );
  return token;
};

/** At startup: print a setup token if setup is still pending. */
export const announceSetupIfPending = async (): Promise<void> => {
  if (await isSetupComplete()) return;
  if (env.SETUP_TOKEN) {
    const hash = hashToken(env.SETUP_TOKEN);
    await db.setup.replaceTokens(hash, ENV_TOKEN_EXPIRY);
    logger.warn(
      { setupUrl: `${env.UI_BASE_URL}/setup` },
      "Core is not set up; use the token from SETUP_TOKEN"
    );
    return;
  }
  await db.setup.removeTokensExpiringFrom(ENV_TOKEN_EXPIRY);
  const token = await issueSetupToken();
  const url = `${env.UI_BASE_URL}/setup`;
  logger.warn(
    { setupUrl: url },
    `Core is not set up. Complete setup at ${url} with this token: ${token}`
  );
};

export interface CompleteSetupInput {
  token: string;
  admin: { email: string; name: string; password: string };
  organization: { name: string; slug: string; code: string };
}

const ADMIN_ROLES = ["admin", "platform_admin"];

export const completeSetup = async (input: CompleteSetupInput) => {
  const passwordHash = await hashPassword(input.admin.password);

  const result = await withTransaction(async (tx) => {
    // Serializes concurrent attempts: the second waits, then sees setup done.
    const instance = await db.setup.lockInstance(tx);
    if (!instance || instance.setup_completed_at) {
      throw new NotFoundError("Setup is already complete");
    }

    const token = await db.setup.findToken(hashToken(input.token), tx);
    if (!token || token.expiresAt <= new Date()) {
      throw new UnauthorizedError("Invalid or expired setup token");
    }

    const { admin, organization } = input;
    if (await db.users.findByExactEmail(admin.email, tx)) {
      throw new ConflictError("A user with this email already exists");
    }
    const clash = await db.organizations.findSlugOrCodeHolder(
      organization.slug,
      organization.code,
      DEFAULT_ORGANIZATION_ID,
      tx
    );
    if (clash) {
      throw new ConflictError(
        "An organization with this slug or code already exists"
      );
    }

    const roles = await db.roles.listUnretiredInService(
      CORE_SERVICE_ID,
      ADMIN_ROLES,
      tx
    );
    if (roles.length !== ADMIN_ROLES.length) {
      throw new Error(
        `Roles ${ADMIN_ROLES.join(", ")} not found — core registers them on start`
      );
    }

    const user = await db.users.insert(
      {
        email: admin.email,
        name: admin.name,
        passwordHash,
        userType: "human",
        isActive: true,
        userRoles: { create: roles.map((role) => ({ roleId: role.id })) },
      },
      tx
    );

    const before = await db.organizations.getRow(DEFAULT_ORGANIZATION_ID, tx);
    const org = await db.organizations.updateById(
      DEFAULT_ORGANIZATION_ID,
      {
        name: organization.name,
        slug: organization.slug,
        code: organization.code,
      },
      tx
    );
    const member = await db.organizations.insertMember(
      { organizationId: org.id, userId: user.id, memberRole: "owner" },
      tx
    );

    await db.setup.markSetupComplete(user.id, tx);
    await db.setup.removeAllTokens(tx);

    await markEmailVerified(tx, { userId: user.id, via: "setup" });

    const auth = { userId: user.id, email: user.email };
    await logAuditTx(tx, {
      auth,
      action: "CREATE",
      entityType: "User",
      entityId: user.id,
      entityName: user.email,
      metadata: { email: user.email, name: user.name, via: "setup" },
    });
    await logAuditTx(tx, {
      auth,
      organizationId: org.id,
      action: "UPDATE",
      entityType: "Organization",
      entityId: org.id,
      entityName: org.name,
      changes: computeChanges(
        { name: before.name, slug: before.slug, code: before.code },
        { name: org.name, slug: org.slug, code: org.code }
      ),
      metadata: { via: "setup" },
    });
    const roleIds = roles.map((role) => role.id);
    await logAuditTx(tx, {
      auth,
      action: "UPDATE",
      entityType: "User",
      entityId: user.id,
      entityName: user.email,
      metadata: { action: "roles_changed", roleIds, via: "setup" },
    });
    await logAuditTx(tx, {
      auth,
      organizationId: org.id,
      action: "CREATE",
      entityType: "OrganizationMember",
      entityId: member.id,
      entityName: user.email,
      metadata: {
        userId: user.id,
        memberRole: member.memberRole,
        via: "setup",
      },
    });

    await emitTx(tx, {
      organizationId: org.id,
      eventType: "tereo.auth.user.created",
      entityType: "User",
      entityId: user.id,
      data: formatUser(user) as unknown as Record<string, unknown>,
    });
    await emitTx(tx, {
      organizationId: org.id,
      eventType: "tereo.auth.user.roles-changed",
      entityType: "User",
      entityId: user.id,
      data: { userId: user.id, email: user.email, roleIds },
    });
    await emitTx(tx, {
      organizationId: org.id,
      eventType: "tereo.auth.organization.member-added",
      entityType: "OrganizationMember",
      entityId: member.id,
      data: {
        organizationId: org.id,
        userId: user.id,
        email: user.email,
        memberRole: member.memberRole,
      },
    });

    return { user, organization: org };
  });

  logger.info(
    { userId: result.user.id, organizationId: result.organization.id },
    "Setup complete"
  );
  return result;
};
