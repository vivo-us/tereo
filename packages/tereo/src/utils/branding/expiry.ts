import { BRANDING_BUCKET, BRANDING_IMAGE_GRACE_MS } from "./storage.js";
import { BadRequestError } from "../errors.js";
import type { Prisma } from "../db/prisma.js";
import db from "../db/index.js";

/**
 * Lock the live objects a profile is about to reference and clear their
 * expiry. The lock orders this against the sweep, so a profile never points
 * at an object the sweep removed.
 */
export const referenceImagesTx = async (
  tx: Prisma.TransactionClient,
  objectIds: string[]
): Promise<void> => {
  const ids = [...new Set(objectIds)];
  if (ids.length === 0) return;
  const rows = await db.objects.lockLiveInBucket(ids, BRANDING_BUCKET, tx);
  if (rows.length !== ids.length) {
    throw new BadRequestError(
      "unknown_branding_image",
      "A referenced branding image does not exist"
    );
  }
  await db.objects.clearDeleteAfter(ids, tx);
};

/**
 * Start the expiry clock on images a profile no longer references, unless
 * another profile still does. Call after the profile write, in its transaction.
 */
export const releaseImagesTx = async (
  tx: Prisma.TransactionClient,
  objectIds: string[],
  now: Date
): Promise<void> => {
  const candidates = [...new Set(objectIds)];
  if (candidates.length === 0) return;
  // Lock first: a profile mid-save that references one of these holds the
  // lock until it commits, and the read below then starts after that commit.
  await db.objects.lockLiveByIds(candidates, tx);
  const referenced = await db.brandingProfiles.referencedObjectIds(tx);
  const dropped = candidates.filter((id) => !referenced.has(id));
  if (dropped.length === 0) return;
  await db.objects.setDeleteAfterIfLive(
    dropped,
    new Date(now.getTime() + BRANDING_IMAGE_GRACE_MS),
    tx
  );
};
