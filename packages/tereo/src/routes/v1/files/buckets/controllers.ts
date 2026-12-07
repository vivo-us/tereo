import type { BucketPolicy } from "../../../../../prisma/generated/client/index.js";
import { broadcastBucketInvalidate } from "../../../../utils/cacheBroadcast.js";
import { assertBucketNameUnreserved } from "../../../../utils/registry.js";
import { createBucketSchema, listBucketsQuerySchema } from "./schemas.js";
import { withTransaction } from "../../../../utils/transaction.js";
import { setAccessLog } from "../../../../middleware/accessLog.js";
import { hasPermission } from "../../../../utils/permissions.js";
import { validateUser } from "../../../../middleware/auth.js";
import { serializeBucket } from "./bucket/controllers.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  validateBody,
  validateQuery,
  refuseQuery,
} from "../../../../utils/validateReq.js";
import {
  bucketEventScope,
  emitTx,
  logAuditTx,
} from "../../../../utils/outbox.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";

export const listBuckets = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(listBucketsQuerySchema, req);

  // `currentUsageBytes` is a BigInt, which the cursor carries as a string.
  const byUsage = query.sort === "currentUsageBytes";
  const { where, orderBy, direction, countWhere } = pageWindow(
    query,
    undefined,
    {
      decodeSortValue: byUsage ? (k) => BigInt(k as string) : undefined,
    }
  );

  const result = await db.buckets.getPaginated({
    userId: auth.userId,
    organizationId: auth.organizationId ?? undefined,
    isAdmin: hasPermission(auth.permissions, "tereo.files.admin"),
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const page = buildCursorPageResponse(
    result,
    query,
    { direction },
    {
      sortValue: byUsage
        ? (b) => b.currentUsageBytes.toString()
        : (b) => b[query.sortPrismaField as keyof typeof b],
    }
  );
  res.json({ ...page, data: page.data.map((b) => serializeBucket(b)) });
};

export const createBucket = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(createBucketSchema, req);

  await db.buckets.checkUniqueByName(body.name);

  const bucket = await withTransaction(async (tx) => {
    await assertBucketNameUnreserved(body.name, tx);
    const created = await db.buckets.create(
      {
        name: body.name,
        description: body.description,
        policy: body.policy as BucketPolicy,
        storageQuotaBytes: body.storageQuotaBytes || undefined,
        createdBy: auth.userId,
        ownerId: auth.userId,
        organizationId: auth.organizationId ?? undefined,
      },
      tx
    );

    await logAuditTx(tx, {
      auth,
      organizationId: created.organizationId ?? undefined,
      action: "CREATE",
      entityType: "bucket",
      entityId: String(created.id),
      entityName: created.name,
      metadata: {
        bucketName: created.name,
        policy: created.policy,
      },
    });

    await emitTx(tx, {
      eventType: "tereo.files.bucket.created",
      ...bucketEventScope(created),
      entityType: "bucket",
      entityId: String(created.id),
      data: {
        bucketName: created.name,
        policy: created.policy,
        versioningEnabled: created.versioningEnabled,
      },
    });

    // The creator's object access is an ordinary grant: listed with the
    // others, and revocable like them. Managing the bucket as its owner
    // needs it too.
    const grant = await db.bucketPermissions.create(
      {
        bucketId: created.id,
        userId: auth.userId,
        canRead: true,
        canWrite: true,
        canDelete: true,
        grantedBy: auth.userId,
      },
      tx
    );

    await logAuditTx(tx, {
      auth,
      organizationId: created.organizationId ?? undefined,
      action: "CREATE",
      entityType: "bucketPermission",
      entityId: String(grant.id),
      entityName: `${created.name}:${grant.userId}`,
      metadata: {
        bucketName: created.name,
        targetUserId: grant.userId,
        canRead: grant.canRead,
        canWrite: grant.canWrite,
        canDelete: grant.canDelete,
      },
    });

    await emitTx(tx, {
      eventType: "tereo.files.permission.granted",
      ...bucketEventScope(created),
      entityType: "bucketPermission",
      entityId: String(grant.id),
      data: {
        bucketName: created.name,
        userId: grant.userId,
        canRead: grant.canRead,
        canWrite: grant.canWrite,
        canDelete: grant.canDelete,
        grantedBy: grant.grantedBy,
      },
    });

    return created;
  });

  setAccessLog(res, { bucketId: bucket.id, operation: "CREATE_BUCKET" });

  // A cache may hold the name's earlier answer: not found, or a deleted
  // bucket of the same name.
  await broadcastBucketInvalidate(bucket.name);

  res.status(201).json(serializeBucket(bucket));
};
