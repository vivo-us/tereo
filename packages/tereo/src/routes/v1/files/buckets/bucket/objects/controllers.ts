import { broadcastObjectInvalidate } from "../../../../../../utils/cacheBroadcast.js";
import { enqueueOrphanBlobCleanupSafe } from "../../../../../../jobs/index.js";
import { setAccessLog } from "../../../../../../middleware/accessLog.js";
import { validateUser } from "../../../../../../middleware/auth.js";
import { withUserRefs } from "../../../../../../utils/users.js";
import db from "../../../../../../utils/db/index.js";
import { bucketNameSchema } from "../../schemas.js";
import type { Request, Response } from "express";
import {
  getAccessibleBucket,
  getPurgeableBucket,
  getReadableBucket,
  isBucketReader,
} from "../../../../../../utils/bucketAccess.js";
import {
  validateBody,
  validateParams,
  validateQuery,
  refuseQuery,
  refuseBody,
} from "../../../../../../utils/validateReq.js";
import {
  bucketEventScope,
  logAuditTx,
  emitTx,
} from "../../../../../../utils/outbox.js";
import {
  BadRequestError,
  ForbiddenError,
} from "../../../../../../utils/errors.js";
import {
  buildCursorPageResponse,
  decodeListCursor,
  encodeListCursor,
  pageWindow,
} from "../../../../../../utils/cursor.js";
import {
  bulkDeleteBodySchema,
  listObjectsExtraQuerySchema,
  listObjectsQuerySchema,
  listPrefixesQuerySchema,
} from "./schemas.js";
import {
  seesBucketHistory,
  serializeDeletedObject,
  serializeObject,
} from "./utils.js";

/**
 * List objects in a bucket
 * GET /buckets/:name/objects
 */
export const listObjects = async (req: Request, res: Response) => {
  const { name } = validateParams(bucketNameSchema, req);

  const bucket = await getReadableBucket(req, name);

  setAccessLog(res, { bucketId: bucket.id, operation: "LIST_OBJECTS" });

  const query = validateQuery(listObjectsQuerySchema, req, {
    siblings: [listObjectsExtraQuerySchema],
  });
  const { deleted } = validateQuery(listObjectsExtraQuerySchema, req, {
    siblings: [listObjectsQuerySchema],
  });

  if (deleted) {
    if (!(await seesBucketHistory(req, bucket))) {
      validateUser(req);
      throw new ForbiddenError(
        "Listing deleted objects takes read access to the bucket"
      );
    }
    // A deleted object's current version is its delete marker: no content
    // to size.
    if (query.sort === "sizeBytes") {
      throw new BadRequestError(
        "invalid_sort",
        "Deleted objects cannot be sorted by sizeBytes"
      );
    }
    const { where, orderBy, direction, countWhere } = pageWindow(query);
    const result = await db.objects.getDeletedPaginated({
      bucketId: bucket.id,
      take: query.limit,
      orderBy,
      where,
      countWhere,
    });
    const page = buildCursorPageResponse(result, query, { direction });
    const named = (await isBucketReader(req, bucket.name))
      ? await withUserRefs(page.data, { deletedByUser: "deletedBy" })
      : page.data.map((o) => ({ ...o, deletedByUser: null }));
    res.json({ ...page, data: named.map(serializeDeletedObject) });
    return;
  }

  // `sizeBytes` lives on content_blobs, which Prisma can't sort by: that
  // path in `getPaginated` is SQL, paged from the decoded (bigint, uuid)
  // cursor rather than a Prisma `where`.
  const bySize = query.sort === "sizeBytes";
  const window = pageWindow(query, undefined, {
    decodeSortValue: bySize ? (k) => BigInt(k as string | number) : undefined,
  });

  const result = await db.objects.getPaginated({
    bucketId: bucket.id,
    take: query.limit,
    orderBy: window.orderBy,
    where: bySize ? query.where : window.where,
    countWhere: window.countWhere,
    sizeBytesCursor:
      bySize && window.cursor
        ? {
            sizeBytes: window.cursor.k as bigint,
            id: String(window.cursor.id),
            inclusive: window.cursor.i === true,
          }
        : undefined,
  });

  const page = buildCursorPageResponse(result, query, window, {
    sortValue: bySize
      ? (o) => o.versions[0]?.contentBlob?.sizeBytes.toString() ?? "0"
      : (o) => o[query.sortPrismaField as keyof typeof o],
  });
  res.json({ ...page, data: page.data.map(serializeObject) });
};

/**
 * List virtual folders (prefixes) + leaf objects under a prefix. Powers the
 * admin UI tree view. Cheap and additive — no schema change required.
 *
 * GET /buckets/:name/objects/prefixes
 */
export const listObjectPrefixes = async (req: Request, res: Response) => {
  const { name } = validateParams(bucketNameSchema, req);
  const query = validateQuery(listPrefixesQuerySchema, req);

  const bucket = await getReadableBucket(req, name);

  setAccessLog(res, { bucketId: bucket.id, operation: "LIST_OBJECT_PREFIXES" });

  // The prefix listing has two independent result sets (folders + leaf objects)
  // so the cursor encodes both sub-positions. Folder sort key is the segment
  // (ASC), object sort key is the object_key (ASC); no HMAC-bound sort/dir
  // since the ordering is fixed.
  // A set that ran out on an earlier page is marked done (`fd` / `od`), so
  // later pages don't list it again from the start.
  let folderCursor: string | undefined;
  let objectCursor: string | undefined;
  let exhausted: { folders?: boolean; objects?: boolean } = {};
  if (query.cursor) {
    const decoded = decodeListCursor(query.cursor, {
      sort: "prefixes",
      sortDir: "asc",
    });
    const both = decoded.k as
      | { f?: string | null; o?: string | null; fd?: boolean; od?: boolean }
      | undefined;
    folderCursor = both?.f ?? undefined;
    objectCursor = both?.o ?? undefined;
    exhausted = { folders: both?.fd === true, objects: both?.od === true };
  }

  const [result, total] = await Promise.all([
    db.objects.listPrefixes(
      bucket.id,
      query.prefix,
      query.delimiter,
      query.limit,
      folderCursor,
      objectCursor,
      exhausted
    ),
    query.includeTotal
      ? db.objects.countPrefixEntries(bucket.id, query.prefix, query.delimiter)
      : undefined,
  ]);

  const hasMore = result.foldersHasMore || result.objectsHasMore;
  const nextCursor = hasMore
    ? encodeListCursor({
        sort: "prefixes",
        sortDir: "asc",
        sortValue: {
          f: result.lastFolderSegment,
          o: result.lastObjectKey,
          fd: !result.foldersHasMore,
          od: !result.objectsHasMore,
        },
        id: "",
      })
    : null;

  // Unified envelope: folders (prefixes) come first, then leaf objects.
  // Each entry carries a `type` discriminator so callers can render a single
  // ordered list without managing two sub-streams.
  const data = [
    ...result.prefixes.map((p) => ({ type: "prefix" as const, ...p })),
    ...result.objects.map((o) => ({ type: "object" as const, ...o })),
  ];

  // Two merged sets (folders, then objects) page forward only.
  res.json({
    data,
    hasMore,
    limit: query.limit,
    nextCursor,
    prevCursor: null,
    ...(total !== undefined && { total }),
  });
};

/**
 * POST /buckets/:name/objects/bulk-delete
 *
 * Soft-deletes many objects in one request. Body is a discriminated union:
 *   - `{ prefix: "images/2024/" }`   — delete every object whose key starts
 *     with the given prefix. Server caps one request at 10,000 objects and
 *     returns `truncated=true` when more remain; the UI should re-invoke.
 *   - `{ ids: [uuid, ...] }`         — delete the exact set of object ids
 *     (max 1000). IDs not matching a live object are silently ignored.
 *
 * Per-object semantics match `DELETE /buckets/:name/objects/by-id/:id`: in a
 * versioned bucket a delete-marker is inserted; in a non-versioned bucket the
 * current version row is dropped and its blob's refcount decremented. One
 * audit entry and one webhook event are written per batch of up to 100
 * objects, in the batch's transaction (per-object events would flood webhook
 * consumers on large folder deletes); cache invalidation is broadcast per key
 * so SDK consumers drop their cached rows promptly.
 */
export const bulkDeleteObjects = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { name } = validateParams(bucketNameSchema, req);
  const body = validateBody(bulkDeleteBodySchema, req);

  const bucket = await getAccessibleBucket(auth, name, "delete");

  const filter =
    body.prefix !== undefined
      ? ({ kind: "prefix", prefix: body.prefix } as const)
      : ({ kind: "ids", ids: body.ids ?? [] } as const);

  const entityName =
    filter.kind === "prefix" ? filter.prefix : `${bucket.name} ids`;
  let batchIndex = 0;
  // An audit entry and an event per batch, in the batch's transaction: a
  // request stopped part-way leaves both for every delete that committed.
  const result = await db.objects.removeObjectsBulk(
    bucket.id,
    filter,
    auth.userId,
    {
      onBatch: async (tx, batch) => {
        const index = batchIndex++;
        await logAuditTx(tx, {
          auth,
          organizationId: bucket.organizationId ?? undefined,
          action: "DELETE",
          entityType: "objects_bulk",
          entityId: bucket.id.toString(),
          entityName,
          metadata: {
            bucketName: bucket.name,
            filter,
            deletedCount: batch.deleted.length,
            objects: batch.deleted,
            versionedTombstone: batch.versioningEnabled,
          },
        });
        await emitTx(tx, {
          eventType: "tereo.files.objects.bulk-deleted",
          ...bucketEventScope(bucket),
          entityType: "bucket",
          entityId: String(bucket.id),
          data: {
            bucketName: bucket.name,
            filter,
            batchIndex: index,
            deletedCount: batch.deleted.length,
            versionedTombstone: batch.versioningEnabled,
            objects: batch.deleted,
          },
        });
      },
    }
  );

  setAccessLog(res, {
    bucketId: bucket.id,
    operation: "BULK_DELETE_OBJECTS",
  });

  // `releasedBlobHashes` contains duplicates (each N-ref blob appears N times
  // in the loop). `removeLockedObject` calls `decRef` on each, so the counts
  // match the actual ref releases; dedupe before enqueuing orphan cleanup so
  // the worker doesn't do repeated no-op scans on the same hash.
  const uniqueReleased = Array.from(new Set(result.releasedBlobHashes));
  for (const hash of uniqueReleased) {
    enqueueOrphanBlobCleanupSafe(hash);
  }

  // Per-key cache invalidation so SDK consumers drop their cached rows.
  // Fire-and-forget (the helper already swallows errors); awaiting in sequence
  // keeps the Redis pipeline bounded for very large deletes.
  for (const obj of result.deletedObjects) {
    await broadcastObjectInvalidate(bucket.name, obj.objectKey);
  }

  res.json({
    deletedCount: result.deletedObjects.length,
    truncated: result.truncated,
  });
};

/**
 * POST /buckets/:name/objects/purge-non-current-versions
 *
 * Soft-deletes every non-current, live `ObjectVersion` row in the bucket and
 * releases its blob ref. The orphan-blob worker reclaims the bytes after the
 * configured grace period. Capped at 10,000 versions per request — when the
 * cap is hit the response sets `truncated: true` and the UI should re-invoke.
 *
 * The current version of every object is untouched, so callers who only ever
 * read the latest content see no change. One audit entry and one webhook
 * event per batch, matching `bulk-delete`. On a core bucket only
 * `tereo.files.admin` may purge.
 */
export const purgeNonCurrentVersions = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { name } = validateParams(bucketNameSchema, req);

  const bucket = await getPurgeableBucket(auth, name);

  let batchIndex = 0;
  // An audit entry and an event per batch, in the batch's transaction, as
  // bulk delete.
  const result = await db.objectVersions.purgeNonCurrentBulk(
    bucket.id,
    auth.userId,
    bucket.versioningEnabled,
    {
      onBatch: async (tx, batch) => {
        const index = batchIndex++;
        await logAuditTx(tx, {
          auth,
          organizationId: bucket.organizationId ?? undefined,
          action: "DELETE",
          entityType: "object_versions_purge",
          entityId: bucket.id.toString(),
          entityName: bucket.name,
          metadata: {
            bucketName: bucket.name,
            purgedCount: batch.versionIds.length,
            bytesFreed: batch.bytesFreed.toString(),
            versionIds: batch.versionIds,
          },
        });
        await emitTx(tx, {
          eventType: "tereo.files.objects.versions.purged",
          ...bucketEventScope(bucket),
          entityType: "bucket",
          entityId: String(bucket.id),
          data: {
            bucketName: bucket.name,
            batchIndex: index,
            purgedCount: batch.versionIds.length,
            bytesFreed: batch.bytesFreed.toString(),
            versionIds: batch.versionIds,
          },
        });
      },
    }
  );

  setAccessLog(res, {
    bucketId: bucket.id,
    operation: "PURGE_NON_CURRENT_VERSIONS",
  });

  // `releasedBlobHashes` may contain duplicates (each N-ref blob appears N
  // times in the loop). The decRef calls above match the count, but enqueue
  // orphan cleanup on the deduped set so the worker doesn't repeat no-op
  // scans.
  const uniqueReleased = Array.from(new Set(result.releasedBlobHashes));
  for (const hash of uniqueReleased) {
    enqueueOrphanBlobCleanupSafe(hash);
  }

  res.json({
    purgedCount: result.purgedCount,
    bytesFreed: result.bytesFreed.toString(),
    truncated: result.truncated,
  });
};
