// @module-tag int
// @module-tag files
// @module-tag job
// @module-tag race
import { processDiskReconShard } from "../../jobs/diskBlobReconciliation.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getRedisClient, redisKey } from "../../utils/redis.js";
import { blobStore } from "../../utils/blobStore/index.js";
import { prisma } from "../../utils/db/prisma.js";
import { randomBytes } from "node:crypto";
import db from "../../utils/db/index.js";
import type { Job } from "bullmq";
import fs from "node:fs/promises";
import env from "../../env.js";
import path from "node:path";
import os from "node:os";
import {
  cleanupTestEntities,
  createTestBucket,
  createTestFile,
  getTestAccessToken,
  uploadTestObject,
} from "../support/files.js";

describe("processDiskReconShard", () => {
  describe("diskBlobReconciliation shard", () => {
    const DAY_MS = 24 * 60 * 60 * 1000;

    const exists = (p: string) =>
      fs.access(p).then(
        () => true,
        () => false
      );

    const runShard = (shard: string) =>
      processDiskReconShard({
        id: `test-${shard}`,
        data: { shard },
        updateProgress: async () => undefined,
      } as unknown as Job<{ shard: string }>);
    let token: string;
    let liveHash: string;
    let liveLocation: string;
    let shard: string;
    let seenKey: string;
    // Orphans share the live blob's directory, so one shard run covers all.
    const orphan = () => liveHash.slice(0, 4) + randomBytes(30).toString("hex");
    const freshOrphan = { location: "" };
    const agedOrphan = { location: "" };
    // Named by the hash alone, as before locations were unique.
    const agedLegacy = { location: "" };
    // The live blob's hash, at a location its row does not point at.
    const staleGeneration = { location: "" };
    const freshGeneration = { location: "" };
    // A copy of the live blob that `place` may still be writing.
    const inFlightCopy = { location: "" };
    const nameOf = (location: string) => path.basename(location);
    const orphans = () => [
      freshOrphan,
      agedOrphan,
      agedLegacy,
      staleGeneration,
      freshGeneration,
      inFlightCopy,
    ];

    beforeAll(async () => {
      token = await getTestAccessToken();
      const bucket = await createTestBucket(token, { policy: "private" });
      const key = "recon.txt";
      await uploadTestObject(
        token,
        bucket.name,
        key,
        createTestFile(
          `live ${randomBytes(8).toString("hex")}`,
          key,
          "text/plain"
        )
      );
      const version = await prisma.objectVersion.findFirst({
        where: { object: { bucketId: bucket.id, objectKey: key } },
      });
      liveHash = version!.contentBlobHash!;
      liveLocation = (await db.contentBlobs.requireByHash(liveHash)).fsPath;
      shard = liveHash.slice(0, 2);
      seenKey = `file-service:reconcile:seen-missing:${shard}:${liveHash.slice(2, 4)}`;

      freshOrphan.location = blobStore.locationFor(orphan());
      agedOrphan.location = blobStore.locationFor(orphan());
      agedLegacy.location = path.join(path.dirname(liveLocation), orphan());
      staleGeneration.location = blobStore.locationFor(liveHash);
      freshGeneration.location = blobStore.locationFor(liveHash);
      inFlightCopy.location = `${liveLocation}.cafebabe.tmp`;
      for (const { location } of orphans()) {
        await fs.mkdir(path.dirname(location), { recursive: true });
        await fs.writeFile(location, "orphan");
      }

      // The aged orphans and the live blob look as if first seen missing two
      // days ago; only its row pointing at it should save the live one.
      const redis = getRedisClient();
      const twoDaysAgo = String(Date.now() - 2 * DAY_MS);
      for (const location of [
        agedOrphan.location,
        agedLegacy.location,
        staleGeneration.location,
        liveLocation,
      ]) {
        await redis.hset(seenKey, nameOf(location), twoDaysAgo);
      }

      await runShard(shard);
    });

    afterAll(async () => {
      for (const { location } of orphans()) {
        await fs.rm(location, { force: true });
      }
      await getRedisClient().hdel(
        seenKey,
        ...orphans().map(({ location }) => nameOf(location))
      );
      await cleanupTestEntities();
    });

    it("keeps a blob its content_blobs row points at and clears its sighting", async () => {
      expect(await exists(liveLocation)).toBe(true);
      expect(
        await getRedisClient().hexists(seenKey, nameOf(liveLocation))
      ).toBe(0);
    });

    it("keeps an orphan on its first sighting, recording when it was seen", async () => {
      expect(await exists(freshOrphan.location)).toBe(true);
      const seen = Number(
        await getRedisClient().hget(seenKey, nameOf(freshOrphan.location))
      );
      expect(Date.now() - seen).toBeLessThan(DAY_MS);
    });

    it("deletes an orphan first seen missing over a day ago", async () => {
      expect(await exists(agedOrphan.location)).toBe(false);
      expect(
        await getRedisClient().hexists(seenKey, nameOf(agedOrphan.location))
      ).toBe(0);
    });

    it("deletes an orphan named by its hash alone, first seen missing over a day ago", async () => {
      expect(await exists(agedLegacy.location)).toBe(false);
    });

    it("deletes a file of a live blob's hash that its row does not point at, first seen over a day ago", async () => {
      expect(await exists(staleGeneration.location)).toBe(false);
    });

    it("keeps, on their first sighting, another generation and a copy of a live blob, recording when they were seen", async () => {
      for (const { location } of [freshGeneration, inFlightCopy]) {
        expect(await exists(location)).toBe(true);
        const seen = Number(
          await getRedisClient().hget(seenKey, nameOf(location))
        );
        expect(Date.now() - seen).toBeLessThan(DAY_MS);
      }
    });
  });

  describe("diskBlobReconciliation against a concurrent upload", () => {
    const DAY_MS = 24 * 60 * 60 * 1000;

    const exists = (p: string) =>
      fs.access(p).then(
        () => true,
        () => false
      );

    const runShard = (shard: string) =>
      processDiskReconShard({
        id: `test-${shard}`,
        data: { shard },
        updateProgress: async () => undefined,
      } as unknown as Job<{ shard: string }>);
    const seenKeyOf = (hash: string) =>
      `file-service:reconcile:seen-missing:${hash.slice(0, 2)}:${hash.slice(2, 4)}`;
    const uniqueHash = randomBytes(32).toString("hex");
    const reusableHash = randomBytes(32).toString("hex");
    const cases = [
      {
        kind: "unique",
        hash: uniqueHash,
        location: blobStore.locationFor(uniqueHash),
      },
      {
        kind: "reusable",
        hash: reusableHash,
        location: path.join(
          path.dirname(blobStore.locationFor(reusableHash)),
          reusableHash
        ),
      },
    ];

    afterAll(async () => {
      for (const { hash, location } of cases) {
        await prisma.contentBlob.deleteMany({ where: { hash } });
        await fs.rm(location, { force: true });
        await getRedisClient().del(seenKeyOf(hash));
      }
    });

    it.each(cases)(
      "leaves a file whose row an upload is creating under the blob's lock, at a $kind location",
      async ({ hash, location }) => {
        const shard = hash.slice(0, 2);
        const seenKey = seenKeyOf(hash);
        await fs.mkdir(path.dirname(location), {
          recursive: true,
        });
        await fs.writeFile(location, "placed");
        await getRedisClient().hset(
          seenKey,
          path.basename(location),
          String(Date.now() - 2 * DAY_MS)
        );

        // Hold the lock as `attach` does: row inserted and file in place, not
        // yet committed, while the shard runs.
        let commit!: () => void;
        const committed = new Promise<void>((r) => (commit = r));
        let locked!: () => void;
        const lockHeld = new Promise<void>((r) => (locked = r));
        const upload = prisma.$transaction(
          async (tx) => {
            await db.contentBlobs.lockHash(hash, tx);
            await tx.contentBlob.create({
              data: {
                hash,
                sizeBytes: 5n,
                fsPath: location,
                wrappedDek: Buffer.alloc(16),
                iv: Buffer.alloc(12),
                masterKeyVersion: 1,
              },
            });
            locked();
            await committed;
          },
          { timeout: 20_000 }
        );
        await lockHeld;

        const run = runShard(shard);
        await new Promise((r) => setTimeout(r, 500));
        commit();
        await upload;
        await run;

        expect(await exists(location)).toBe(true);
      }
    );
  });

  describe("diskBlobReconciliation over runs", () => {
    const runShard = (shard: string) =>
      processDiskReconShard({
        id: `test-${shard}`,
        data: { shard },
        updateProgress: async () => undefined,
      } as unknown as Job<{ shard: string }>);
    const storage = { previous: "", root: "" };
    const ceiling = { previous: 0 };
    // A shard of five unreferenced files, two checked per run.
    const shard = "f0";
    const sub = "0d";
    const names = Array.from(
      { length: 5 },
      (_, i) =>
        `${shard}${sub}${String(i).padStart(2, "0")}${randomBytes(29).toString("hex")}`
    ).sort();
    const seenKey = redisKey(
      `file-service:reconcile:seen-missing:${shard}:${sub}`
    );
    const cursorKey = redisKey(`file-service:reconcile:cursor:${shard}`);
    const sighted = async () => (await getRedisClient().hkeys(seenKey)).sort();

    beforeAll(async () => {
      storage.previous = env.FILE_SERVICE_STORAGE_PATH;
      ceiling.previous =
        env.FILE_SERVICE_DISK_RECONCILIATION_MAX_FILES_PER_SHARD;
      storage.root = await fs.mkdtemp(path.join(os.tmpdir(), "recon-"));
      env.FILE_SERVICE_STORAGE_PATH = storage.root;
      env.FILE_SERVICE_DISK_RECONCILIATION_MAX_FILES_PER_SHARD = 2;
      const dir = path.join(storage.root, "blobs", shard, sub);
      await fs.mkdir(dir, { recursive: true });
      for (const name of names) await fs.writeFile(path.join(dir, name), "x");
      await getRedisClient().del(seenKey, cursorKey);
    });

    afterAll(async () => {
      env.FILE_SERVICE_STORAGE_PATH = storage.previous;
      env.FILE_SERVICE_DISK_RECONCILIATION_MAX_FILES_PER_SHARD =
        ceiling.previous;
      await fs.rm(storage.root, { recursive: true, force: true });
      await getRedisClient().del(seenKey, cursorKey);
    });

    it("takes no note of a file that vanished after it was listed", async () => {
      const gone = `${shard}${sub}ff${randomBytes(29).toString("hex")}`;
      const listBlobs = blobStore.listBlobs.bind(blobStore);
      const spy = vi
        .spyOn(blobStore, "listBlobs")
        .mockImplementationOnce(async function* () {
          yield {
            name: gone,
            hash: gone,
            location: path.join(storage.root, "blobs", shard, sub, gone),
            cursor: { sub, afterFile: gone },
          };
        });
      try {
        await runShard(shard);
        expect(await sighted()).toEqual([]);
      } finally {
        spy.mockImplementation(listBlobs);
        spy.mockRestore();
        await getRedisClient().del(seenKey, cursorKey);
      }
    });

    it("resumes where the last run's ceiling stopped it, and starts over once done", async () => {
      await runShard(shard);
      expect(await sighted()).toEqual(names.slice(0, 2));
      expect(await getRedisClient().get(cursorKey)).not.toBeNull();

      await runShard(shard);
      expect(await sighted()).toEqual(names.slice(0, 4));

      await runShard(shard);
      expect(await sighted()).toEqual(names);
      expect(await getRedisClient().get(cursorKey)).toBeNull();

      // Starting over: the first files are seen again, not skipped.
      await getRedisClient().del(seenKey);
      await runShard(shard);
      expect(await sighted()).toEqual(names.slice(0, 2));
    });
  });
});
