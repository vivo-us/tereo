import { PERMISSIONS } from "../../../../../../../../definitions/permissions.js";
import { revokeShareTx } from "../../../../../../../../utils/shareRevocation.js";
import { withTransaction } from "../../../../../../../../utils/transaction.js";
import { setAccessLog } from "../../../../../../../../middleware/accessLog.js";
import { hasPermission } from "../../../../../../../../utils/permissions.js";
import { validateUser } from "../../../../../../../../middleware/auth.js";
import { hashPassword } from "../../../../../../../../utils/password.js";
import { shareIdParamSchema, updateShareBodySchema } from "./schemas.js";
import db from "../../../../../../../../utils/db/index.js";
import type { UpdateShareBody } from "./schemas.js";
import type { Request, Response } from "express";
import {
  assertNotCoreBucket,
  canManageBucket,
  canWriteBucket,
  getGrantedBucket,
  validateBucketPermission,
} from "../../../../../../../../utils/bucketAccess.js";
import {
  validateBody,
  validateParams,
  refuseQuery,
  refuseBody,
} from "../../../../../../../../utils/validateReq.js";
import {
  assertIfMatch,
  lockRow,
} from "../../../../../../../../middleware/etag.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../../../../../../utils/errors.js";
import {
  bucketEventScope,
  logAuditTx,
  computeChanges,
  emitTx,
} from "../../../../../../../../utils/outbox.js";
import {
  serializeShare,
  archiveExpiryFor,
  validateShareTtl,
} from "../../controllers.js";

/**
 * What a share's ETag covers: the share as `GET` shows it, less its download
 * count and the status derived from it and from the clock, which change
 * without an edit of the share.
 */
export const shareVersion = (representation: unknown): unknown => {
  const {
    downloadCount: _downloadCount,
    status: _status,
    ...share
  } = representation as ReturnType<typeof serializeShare>;
  return share;
};

/**
 * GET /buckets/:name/shares/by-id/:id
 */
export const getShare = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { name, id } = validateParams(shareIdParamSchema, req);

  const bucket = await getGrantedBucket(auth, name, "read");
  setAccessLog(res, { bucketId: bucket.id, operation: "GET_SHARE" });

  const share = await db.shares.get(id);
  if (share.bucketId !== bucket.id) {
    throw new NotFoundError("Share not found");
  }

  const revealToken =
    share.createdByUserId === auth.userId || (await canWriteBucket(auth, name));
  res.json(serializeShare(share, { revealToken }));
};

/**
 * Whether the edit makes the share reach further: drops its password, lifts
 * or raises its download cap, or moves its expiry later.
 */
const loosensShare = (
  existing: {
    passwordHash: string | null;
    maxDownloads: number | null;
    expiresAt: Date | null;
  },
  body: UpdateShareBody,
  expiresAt: Date | undefined
): boolean => {
  if (body.password === null && existing.passwordHash) return true;
  if (
    body.maxDownloads !== undefined &&
    existing.maxDownloads !== null &&
    (body.maxDownloads === null || body.maxDownloads > existing.maxDownloads)
  ) {
    return true;
  }
  return (
    !!expiresAt &&
    !!existing.expiresAt &&
    expiresAt.getTime() > existing.expiresAt.getTime()
  );
};

/**
 * PATCH /buckets/:name/shares/by-id/:id
 */
export const updateShare = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { name, id } = validateParams(shareIdParamSchema, req);
  const body = validateBody(updateShareBodySchema, req);

  const bucket = await getGrantedBucket(auth, name, "read");
  assertNotCoreBucket(bucket);

  const existing = await db.shares.get(id);
  if (existing.bucketId !== bucket.id) {
    throw new NotFoundError("Share not found");
  }
  // Creator (still holding the read grant checked above) or a user with
  // bucket write may edit; admins pass the check. Permission only: shares go
  // on in a retired bucket.
  if (existing.createdByUserId !== auth.userId) {
    await validateBucketPermission(auth, name, "write");
  }
  if (existing.revokedAt) {
    throw new ConflictError("Cannot update a revoked share", "share_revoked");
  }

  // `null` asks for the longest expiry allowed, from now: no share lives
  // forever.
  const expiresAt =
    "expiresAt" in body ? validateShareTtl(body.expiresAt) : undefined;

  if (
    loosensShare(existing, body, expiresAt) &&
    existing.createdByUserId !== auth.userId &&
    !hasPermission(auth.permissions, PERMISSIONS.admin) &&
    !(await canManageBucket(auth, name, "write"))
  ) {
    throw new ForbiddenError(
      "Only the share's creator or the bucket's manager can remove its password, lift its download cap or extend its expiry"
    );
  }

  const update: Parameters<typeof db.shares.update>[1] = {};
  if ("urlFilename" in body) update.urlFilename = body.urlFilename;
  if (expiresAt) update.expiresAt = expiresAt;
  if ("maxDownloads" in body) update.maxDownloads = body.maxDownloads;
  if ("note" in body) update.note = body.note;
  if ("password" in body) {
    update.passwordHash =
      body.password === null
        ? null
        : body.password
          ? await hashPassword(body.password)
          : null;
  }

  // An archive share serves its archive request, which expires on its own;
  // a later share expiry carries the archive along, as on create.
  const archiveExpiresAt =
    existing.kind === "ARCHIVE" && existing.archiveRequest && expiresAt
      ? archiveExpiryFor(expiresAt)
      : null;

  const updated = await withTransaction(async (tx) => {
    await assertIfMatch(req, tx, () => lockRow(tx, '"files"."shares"', id));
    if (
      archiveExpiresAt &&
      existing.archiveRequest &&
      archiveExpiresAt > existing.archiveRequest.expiresAt
    ) {
      await db.archives.updateExpiry(
        existing.archiveRequest.id,
        archiveExpiresAt,
        tx
      );
    }
    const next = await db.shares.update(id, update, tx);

    // Shallow before/after for audit log — exclude password fields.
    const before: Record<string, unknown> = {
      urlFilename: existing.urlFilename,
      expiresAt: existing.expiresAt,
      maxDownloads: existing.maxDownloads,
      note: existing.note,
      hasPassword: Boolean(existing.passwordHash),
    };
    const after: Record<string, unknown> = {
      urlFilename: next.urlFilename,
      expiresAt: next.expiresAt,
      maxDownloads: next.maxDownloads,
      note: next.note,
      hasPassword: Boolean(next.passwordHash),
    };
    await logAuditTx(tx, {
      auth,
      organizationId: bucket.organizationId ?? undefined,
      action: "UPDATE",
      entityType: "share",
      entityId: next.id,
      changes: computeChanges(before, after),
      // `hasPassword` alone misses one password replaced by another.
      metadata: {
        bucketName: bucket.name,
        kind: next.kind,
        passwordChanged: "password" in body,
      },
    });

    await emitTx(tx, {
      eventType: "tereo.files.share.updated",
      ...bucketEventScope(bucket),
      entityType: "share",
      entityId: next.id,
      data: { bucketName: bucket.name, kind: next.kind },
    });

    return next;
  });

  setAccessLog(res, { bucketId: bucket.id, operation: "UPDATE_SHARE" });

  res.json(serializeShare(updated, { revealToken: true }));
};

/**
 * DELETE /buckets/:name/shares/by-id/:id — soft revoke.
 */
export const revokeShare = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { name, id } = validateParams(shareIdParamSchema, req);

  const bucket = await getGrantedBucket(auth, name, "read");

  const existing = await db.shares.get(id);
  if (existing.bucketId !== bucket.id) {
    throw new NotFoundError("Share not found");
  }
  if (existing.createdByUserId !== auth.userId) {
    await validateBucketPermission(auth, name, "delete");
  }
  if (existing.revokedAt) {
    // Idempotent — already revoked.
    res.status(204).send();
    return;
  }

  // Only the first of two concurrent revokes is audited.
  await withTransaction((tx) =>
    revokeShareTx(tx, auth, { id, kind: existing.kind, bucket })
  );

  setAccessLog(res, { bucketId: bucket.id, operation: "REVOKE_SHARE" });

  res.status(204).send();
};
