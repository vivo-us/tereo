import { broadcastBucketInvalidate } from "../../../../../../utils/cacheBroadcast.js";
import { notifyBucketAccessChangedTx } from "../../../../../../utils/realtime.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { setAccessLog } from "../../../../../../middleware/accessLog.js";
import { canActInOrganization } from "../../../../../../utils/users.js";
import { assertIfMatch } from "../../../../../../middleware/etag.js";
import { BadRequestError } from "../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../middleware/auth.js";
import { grantTx } from "../../../../../../utils/bucketGrants.js";
import { transferOwnershipBodySchema } from "./schemas.js";
import db from "../../../../../../utils/db/index.js";
import { serializeBucket } from "../controllers.js";
import { bucketNameSchema } from "../../schemas.js";
import type { Request, Response } from "express";
import {
  assertNotCoreBucket,
  assertOwnerTransferable,
} from "../../../../../../utils/bucketAccess.js";
import {
  validateBody,
  validateParams,
  refuseQuery,
} from "../../../../../../utils/validateReq.js";
import {
  bucketEventScope,
  emitTx,
  logAuditTx,
} from "../../../../../../utils/outbox.js";

/**
 * Transfer a bucket's ownership (`tereo.files.admin` only)
 * PUT /buckets/:name/owner
 */
export const transferBucketOwnership = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { name } = validateParams(bucketNameSchema, req);
  const body = validateBody(transferOwnershipBodySchema, req);

  const bucket = await db.buckets.getByName(name);
  assertNotCoreBucket(bucket);
  assertOwnerTransferable(bucket);

  const user = await db.users.getFromBody(body.userId);
  if (!user.isActive) {
    throw new BadRequestError(
      "user_inactive",
      `User ${body.userId} is deactivated`
    );
  }
  if (
    bucket.organizationId &&
    !(await canActInOrganization(body.userId, bucket.organizationId))
  ) {
    throw new BadRequestError(
      "user_not_in_organization",
      `User ${body.userId} is not in the bucket's organization`
    );
  }

  setAccessLog(res, { bucketId: bucket.id, operation: "TRANSFER_OWNERSHIP" });

  const { updated, previousOwnerId, granted } = await withTransaction(
    async (tx) => {
      await assertIfMatch(req, tx, () =>
        db.buckets.getForUpdate(bucket.id, tx)
      );
      const { bucket: next, previousOwnerId } = await db.buckets.setOwner(
        bucket.id,
        body.userId,
        tx
      );

      // The owner manages the bucket only while holding an active grant.
      const existing = await db.bucketPermissions.getByBucketAndUser(
        bucket.id,
        body.userId,
        tx
      );
      const granted =
        !existing || existing.revokedAt
          ? await grantTx(
              tx,
              auth,
              next,
              body.userId,
              { canRead: true, canWrite: true, canDelete: true },
              existing
            )
          : null;

      if (previousOwnerId !== next.ownerId) {
        await logAuditTx(tx, {
          auth,
          organizationId: next.organizationId ?? undefined,
          action: "UPDATE",
          entityType: "bucket",
          entityId: String(next.id),
          entityName: next.name,
          changes: { ownerId: { old: previousOwnerId, new: next.ownerId } },
          metadata: { bucketName: next.name },
        });

        await emitTx(tx, {
          eventType: "tereo.files.bucket.owner-changed",
          ...bucketEventScope(next),
          entityType: "bucket",
          entityId: String(next.id),
          data: {
            bucketName: next.name,
            ownerId: next.ownerId,
            previousOwnerId,
          },
        });
      }

      if (previousOwnerId !== next.ownerId || granted) {
        await notifyBucketAccessChangedTx(
          tx,
          [previousOwnerId, next.ownerId],
          next.name
        );
      }
      return { updated: next, previousOwnerId, granted };
    }
  );

  if (previousOwnerId !== updated.ownerId || granted) {
    await broadcastBucketInvalidate(updated.name);
  }

  res.json(serializeBucket(updated));
};
