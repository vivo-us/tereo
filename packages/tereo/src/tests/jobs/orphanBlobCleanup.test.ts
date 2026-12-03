// @module-tag int
// @module-tag files
// @module-tag job
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getOrphanBlobCleanupQueue } from "../../jobs/queues.js";
import type { SaveBlobResult } from "../../utils/storage.js";
import { blobStore } from "../../utils/blobStore/index.js";
import { saveBlobBuffer } from "../../utils/storage.js";
import { prisma } from "../../utils/db/prisma.js";
import db from "../../utils/db/index.js";
import { randomUUID } from "crypto";
import env from "../../env.js";
import path from "path";
import {
  enqueueOrphanBlobCleanup,
  processOrphanBlobCleanup,
} from "../../jobs/orphanBlobCleanup.js";
import {
  cleanupTestEntities,
  createTestBucket,
  createTestFile,
  getTestAccessToken,
  uploadTestObject,
} from "../support/files.js";

describe("processOrphanBlobCleanup", () => {
  const jobsFor = async (hash: string) => {
    const jobs = await getOrphanBlobCleanupQueue().getJobs(
      ["wait", "delayed", "active", "completed", "failed"],
      0,
      -1
    );
    return jobs.filter((j) => j.data.hash === hash);
  };
  let token: string;
  const hashes: string[] = [];

  beforeAll(async () => {
    token = await getTestAccessToken();
  });

  afterAll(async () => {
    for (const hash of hashes) {
      for (const job of await jobsFor(hash)) await job.remove();
    }
    await cleanupTestEntities();
  });

  const orphanedBlob = async (key: string) => {
    const bucket = await createTestBucket(token, { policy: "private" });
    await uploadTestObject(
      token,
      bucket.name,
      key,
      createTestFile(`payload ${key} ${Date.now()}`, key, "text/plain")
    );
    const version = await prisma.objectVersion.findFirst({
      where: { object: { bucketId: bucket.id, objectKey: key } },
    });
    const hash = version!.contentBlobHash!;
    hashes.push(hash);
    await prisma.contentBlob.update({
      where: { hash },
      data: { refCount: 0, orphanedAt: new Date() },
    });
    return hash;
  };

  it("silently skips a hash whose row doesn't exist (happy path)", async () => {
    // claimOrphan returns null for a missing hash; processor should be a
    // clean no-op.
    await expect(
      processOrphanBlobCleanup(
        "0000000000000000000000000000000000000000000000000000000000000000"
      )
    ).resolves.toBeUndefined();
  });

  it("silently skips a hash whose orphan grace has not elapsed (error path)", async () => {
    // Upload an object then delete it so the blob is orphan-but-within-grace.
    // The cleanup must not purge it.
    const bucket = await createTestBucket(token, { policy: "private" });
    const key = "orphan.txt";
    const upload = await uploadTestObject(
      token,
      bucket.name,
      key,
      createTestFile("payload", key, "text/plain")
    );

    const version = await prisma.objectVersion.findFirst({
      where: { object: { bucketId: bucket.id, objectKey: key } },
    });
    const hash = version!.contentBlobHash!;

    // Simulate the delete path's refcount drop + orphan marker.
    await prisma.contentBlob.update({
      where: { hash },
      data: { refCount: 0, orphanedAt: new Date() },
    });

    // The grace window is env-configured; we're well within it. The processor
    // should skip (returns undefined) and leave the row intact.
    await expect(processOrphanBlobCleanup(hash)).resolves.toBeUndefined();
    const still = await prisma.contentBlob.findUnique({ where: { hash } });
    expect(still).not.toBeNull();

    // Avoid unused-var lint
    expect(upload.etag).toBeDefined();
  });

  it("checks again later when the blob is still orphaned but within grace", async () => {
    const hash = await orphanedBlob("recheck.txt");
    await processOrphanBlobCleanup(hash);
    const jobs = await jobsFor(hash);
    expect(jobs.map((j) => j.id)).toEqual([
      expect.stringMatching(new RegExp(`^orphan__${hash}__\\d+__r\\d+$`)),
    ]);
    expect(await jobs[0].isDelayed()).toBe(true);
  });

  it("gives a blob orphaned again its own job", async () => {
    const hash = await orphanedBlob("reorphan.txt");
    await enqueueOrphanBlobCleanup(hash);
    await enqueueOrphanBlobCleanup(hash);
    expect(await jobsFor(hash)).toHaveLength(1);

    // Revived and released again: a later orphaned_at.
    await prisma.contentBlob.update({
      where: { hash },
      data: { orphanedAt: new Date(Date.now() + 1000) },
    });
    await enqueueOrphanBlobCleanup(hash);
    expect(await jobsFor(hash)).toHaveLength(2);
  });

  it("enqueues nothing for a blob that is referenced again", async () => {
    const hash = await orphanedBlob("revived.txt");
    await prisma.contentBlob.update({
      where: { hash },
      data: { refCount: 1, orphanedAt: null },
    });
    await enqueueOrphanBlobCleanup(hash);
    expect(await jobsFor(hash)).toHaveLength(0);
  });

  it("repairs the count of a blob a live version references instead of deleting it", async () => {
    const hash = await orphanedBlob("drifted.txt");
    const pastGrace = new Date(
      Date.now() - (env.FILE_SERVICE_ORPHAN_BLOB_GRACE_SECONDS + 60) * 1000
    );
    await prisma.contentBlob.update({
      where: { hash },
      data: { orphanedAt: pastGrace },
    });

    await processOrphanBlobCleanup(hash);

    expect(
      await prisma.contentBlob.findUnique({ where: { hash } })
    ).toMatchObject({ refCount: 1, orphanedAt: null });
    const { fsPath } = await db.contentBlobs.requireByHash(hash);
    expect(await blobStore.exists(fsPath)).toBe(true);
    expect(
      await prisma.objectVersion.count({ where: { contentBlobHash: hash } })
    ).toBe(1);
  });

  it(
    "deletes the file after its row's removal commits, sparing an upload of the same content in between",
    { tags: ["race"] },
    async () => {
      const bucket = await createTestBucket(token, { policy: "private" });
      const body = `payload race ${Date.now()}`;
      const upload = (key: string) =>
        uploadTestObject(
          token,
          bucket.name,
          key,
          createTestFile(body, key, "text/plain")
        );
      await upload("first.txt");
      const version = await prisma.objectVersion.findFirst({
        where: { object: { bucketId: bucket.id, objectKey: "first.txt" } },
      });
      const hash = version!.contentBlobHash!;
      hashes.push(hash);
      const claimed = (await db.contentBlobs.requireByHash(hash)).fsPath;
      await prisma.objectVersion.update({
        where: { id: version!.id },
        data: { deletedAt: new Date() },
      });
      await prisma.contentBlob.update({
        where: { hash },
        data: {
          refCount: 0,
          orphanedAt: new Date(
            Date.now() -
              (env.FILE_SERVICE_ORPHAN_BLOB_GRACE_SECONDS + 60) * 1000
          ),
        },
      });

      // The upload attaches under the blob's lock: it would wait for the end of
      // a transaction the delete ran in, and the test would time out.
      const realDelete = blobStore.delete.bind(blobStore);
      const deleted: string[] = [];
      const spy = vi
        .spyOn(blobStore, "delete")
        .mockImplementationOnce(async (location) => {
          await upload("second.txt");
          deleted.push(location);
          return await realDelete(location);
        });
      try {
        await processOrphanBlobCleanup(hash);
      } finally {
        spy.mockRestore();
      }

      expect(deleted).toEqual([claimed]);
      expect(await blobStore.exists(claimed)).toBe(false);
      const recreated = await db.contentBlobs.requireByHash(hash);
      expect(recreated.refCount).toBe(1);
      expect(recreated.fsPath).not.toBe(claimed);
      expect(await blobStore.exists(recreated.fsPath)).toBe(true);
    }
  );

  it(
    "deletes a file at a reusable location under the blob's lock, sparing an older version's upload of the same content there",
    { tags: ["race"] },
    async () => {
      const body = Buffer.from(`legacy ${randomUUID()}`);
      const first = await saveBlobBuffer(body);
      const { hash } = first;
      hashes.push(hash);
      const legacy = path.join(path.dirname(first.fsPath), hash);
      // As an older version's `attach` does, at the hash alone.
      const attachAtLegacy = (saved: SaveBlobResult) =>
        prisma.$transaction((tx) =>
          db.contentBlobs.attach(
            {
              hash,
              sizeBytes: BigInt(saved.sizeBytes),
              fsPath: legacy,
              wrappedDek: saved.keyMaterial.wrappedDek,
              iv: saved.keyMaterial.iv,
              masterKeyVersion: saved.keyMaterial.masterKeyVersion,
              stagedPath: saved.stagedPath,
            },
            tx
          )
        );
      await attachAtLegacy(first);
      await prisma.contentBlob.update({
        where: { hash },
        data: {
          refCount: 0,
          orphanedAt: new Date(
            Date.now() -
              (env.FILE_SERVICE_ORPHAN_BLOB_GRACE_SECONDS + 60) * 1000
          ),
        },
      });

      // The upload starts once the row is gone and the delete is due. It
      // must wait for the delete's lock, or the delete removes its file.
      const second = await saveBlobBuffer(body);
      let reupload: Promise<unknown> | undefined;
      let reuploadedBeforeDelete = false;
      const realDelete = blobStore.delete.bind(blobStore);
      const spy = vi
        .spyOn(blobStore, "delete")
        .mockImplementationOnce(async (location) => {
          let done = false;
          reupload = attachAtLegacy(second).finally(() => (done = true));
          await new Promise((r) => setTimeout(r, 300));
          reuploadedBeforeDelete = done;
          return await realDelete(location);
        });
      try {
        await processOrphanBlobCleanup(hash);
      } finally {
        spy.mockRestore();
      }
      await reupload;

      expect(reuploadedBeforeDelete).toBe(false);
      expect(await blobStore.exists(legacy)).toBe(true);
      expect((await db.contentBlobs.requireByHash(hash)).fsPath).toBe(legacy);
      await prisma.contentBlob.delete({ where: { hash } });
      await blobStore.delete(legacy);
    }
  );

  it("refuses a reference count below zero", async () => {
    const hash = await orphanedBlob("negative.txt");
    await expect(
      prisma.contentBlob.update({ where: { hash }, data: { refCount: -1 } })
    ).rejects.toThrow();
    await expect(
      prisma.$transaction((tx) => db.contentBlobs.decRef(hash, tx))
    ).rejects.toThrow(/content_blobs_ref_count_nonnegative/);
    await expect(
      prisma.$transaction((tx) => db.contentBlobs.decRefMany([hash], tx))
    ).rejects.toThrow(/content_blobs_ref_count_nonnegative/);
    expect(
      await prisma.contentBlob.findUnique({ where: { hash } })
    ).toMatchObject({ refCount: 0 });
  });
});
