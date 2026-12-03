import { enqueueOrphanBlobCleanupSafe } from "../../jobs/index.js";
import { brandingObjectKey, type CheckedImage } from "./images.js";
import { broadcastObjectInvalidate } from "../cacheBroadcast.js";
import { withTransaction } from "../transaction.js";
import { saveBlobStream } from "../storage.js";
import type { Prisma } from "../db/prisma.js";
import { logAuditTx } from "../outbox.js";
import { Readable } from "node:stream";
import db from "../db/index.js";

export const BRANDING_BUCKET = "tereo-branding";

// Covers uploads not yet saved into a profile and pages already rendered with
// a just-replaced image.
export const BRANDING_IMAGE_GRACE_MS = 24 * 60 * 60 * 1000;

export type StoredImage = { objectId: string; objectKey: string };

export type LiveImage = StoredImage & { sizeBytes: number };

/** A live object holding this content, under whichever extension it was stored. */
export const getLiveImageByHash = async (
  sha256: string,
  tx?: Prisma.TransactionClient
): Promise<LiveImage | null> => {
  const row = await db.objects.findLiveByKeyPrefix(
    BRANDING_BUCKET,
    `${sha256}.`,
    tx
  );
  if (!row) return null;
  return {
    objectId: row.id,
    objectKey: row.objectKey,
    sizeBytes: Number(row.versions[0]?.contentBlob?.sizeBytes ?? 0),
  };
};

/**
 * Reusing an unreferenced image restarts its grace period, so it cannot expire
 * before the caller's profile references it. A null `delete_after` means a
 * profile references it: left alone. Returns false when the object is gone.
 */
const extendExpiryTx = async (
  tx: Prisma.TransactionClient,
  objectId: string
): Promise<boolean> => {
  const rows = await db.objects.lockLiveById(objectId, tx);
  if (rows.length === 0) return false;
  await db.objects.extendDeleteAfter(
    objectId,
    new Date(Date.now() + BRANDING_IMAGE_GRACE_MS),
    tx
  );
  return true;
};

/**
 * Store a checked image under its content-addressed key. A live object with
 * that key is reused as is; a new one expires after the grace period unless a
 * profile references it first.
 */
export const storeBrandingImage = async (
  image: CheckedImage,
  actorUserId: string
): Promise<StoredImage> => {
  const key = brandingObjectKey(image);
  const bucket = await db.buckets.getByName(BRANDING_BUCKET);

  const existing = await getLiveImageByHash(image.sha256);
  if (existing?.objectKey === key) {
    const stillLive = await withTransaction((tx) =>
      extendExpiryTx(tx, existing.objectId)
    );
    if (stillLive) return { objectId: existing.objectId, objectKey: key };
  }

  const saved = await saveBlobStream(Readable.from(image.buffer));
  let written;
  try {
    written = await withTransaction(async (tx) => {
      // Same lock upsertWithBlob takes: the check below and the write it
      // guards cannot interleave with another store of this key.
      await db.objects.lockKey(bucket.id, key, tx);
      const live = await db.objects.findLiveIdByKey(bucket.id, key, tx);
      if (live && (await extendExpiryTx(tx, live.id))) {
        return { reused: true as const, id: live.id, released: [] as string[] };
      }
      const result = await db.objects.upsertWithBlob(
        {
          bucketId: bucket.id,
          objectKey: key,
          contentType: image.mime,
          contentBlobHash: saved.hash,
          sizeBytes: BigInt(saved.sizeBytes),
          etag: saved.etag,
          createdBy: actorUserId,
          stagedPath: saved.stagedPath,
          deleteAfter: new Date(Date.now() + BRANDING_IMAGE_GRACE_MS),
        },
        saved.fsPath,
        saved.keyMaterial,
        tx
      );
      await logAuditTx(tx, {
        auth: { userId: actorUserId, email: null },
        action: "CREATE",
        entityType: "object",
        entityId: String(result.object.id),
        entityName: key,
        metadata: {
          bucketName: BRANDING_BUCKET,
          objectKey: key,
          contentType: image.mime,
        },
      });
      return {
        reused: false as const,
        id: result.object.id,
        released: result.releasedBlobHashes,
      };
    });
  } catch (err) {
    await db.contentBlobs.releaseStaged(saved);
    throw err;
  }

  if (written.reused) {
    await db.contentBlobs.releaseStaged(saved);
    return { objectId: written.id, objectKey: key };
  }
  for (const hash of written.released) enqueueOrphanBlobCleanupSafe(hash);
  await broadcastObjectInvalidate(BRANDING_BUCKET, key);
  return { objectId: written.id, objectKey: key };
};
