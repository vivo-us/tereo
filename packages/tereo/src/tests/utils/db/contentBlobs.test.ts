// @module-tag int
// @module-tag files
import type { SaveBlobResult } from "../../../utils/storage.js";
import { saveBlobBuffer } from "../../../utils/storage.js";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../../../utils/db/prisma.js";
import db from "../../../utils/db/index.js";
import { randomBytes } from "crypto";
import fs from "fs/promises";
import path from "path";

describe("db.contentBlobs.releaseStaged", () => {
  const hashes: string[] = [];

  afterAll(async () => {
    await prisma.contentBlob.deleteMany({ where: { hash: { in: hashes } } });
  });

  const exists = (p: string) =>
    fs.access(p).then(
      () => true,
      () => false
    );

  const save = async (body: Buffer) => {
    const saved = await saveBlobBuffer(body);
    hashes.push(saved.hash);
    return saved;
  };

  const attach = (
    saved: SaveBlobResult,
    tx: Parameters<typeof db.contentBlobs.attach>[1]
  ) =>
    db.contentBlobs.attach(
      {
        hash: saved.hash,
        sizeBytes: BigInt(saved.sizeBytes),
        fsPath: saved.fsPath,
        wrappedDek: saved.keyMaterial.wrappedDek,
        iv: saved.keyMaterial.iv,
        masterKeyVersion: saved.keyMaterial.masterKeyVersion,
        stagedPath: saved.stagedPath,
      },
      tx
    );

  it("deletes the file a write placed before its transaction rolled back", async () => {
    const saved = await save(randomBytes(64));
    await expect(
      prisma.$transaction(async (tx) => {
        await attach(saved, tx);
        expect(await exists(saved.fsPath)).toBe(true);
        throw new Error("write failed");
      })
    ).rejects.toThrow("write failed");

    await db.contentBlobs.releaseStaged(saved);

    expect(await exists(saved.fsPath)).toBe(false);
    expect(await exists(saved.stagedPath)).toBe(false);
  });

  it("keeps the file of a write whose commit succeeded", async () => {
    const saved = await save(randomBytes(64));
    await prisma.$transaction((tx) => attach(saved, tx));

    await db.contentBlobs.releaseStaged(saved);

    expect(await exists(saved.fsPath)).toBe(true);
  });

  it(
    "leaves the file of an upload of the same content that is creating the row",
    { tags: ["race"] },
    async () => {
      const body = randomBytes(64);
      const creating = await save(body);
      const failed = await save(body);

      // `creating` holds the blob's lock with its file placed, uncommitted.
      let commit!: () => void;
      const committed = new Promise<void>((r) => (commit = r));
      let placed!: () => void;
      const filePlaced = new Promise<void>((r) => (placed = r));
      const upload = prisma.$transaction(
        async (tx) => {
          await attach(creating, tx);
          placed();
          await committed;
        },
        { timeout: 20_000 }
      );
      await filePlaced;

      // Not under the lock: it finishes while the upload still holds it.
      await db.contentBlobs.releaseStaged(failed);
      commit();
      await upload;

      expect(failed.fsPath).not.toBe(creating.fsPath);
      expect(await exists(creating.fsPath)).toBe(true);
      expect((await db.contentBlobs.requireByHash(creating.hash)).fsPath).toBe(
        creating.fsPath
      );
    }
  );

  it(
    "at a reusable location, waits for an upload creating the row there and keeps its file",
    { tags: ["race"] },
    async () => {
      const body = randomBytes(64);
      // As an older version issues it: the hash alone.
      const atLegacy = (saved: SaveBlobResult) => ({
        ...saved,
        fsPath: path.join(path.dirname(saved.fsPath), saved.hash),
      });
      const creating = atLegacy(await save(body));
      const failed = atLegacy(await save(body));

      let commit!: () => void;
      const committed = new Promise<void>((r) => (commit = r));
      let placed!: () => void;
      const filePlaced = new Promise<void>((r) => (placed = r));
      const upload = prisma.$transaction(
        async (tx) => {
          await attach(creating, tx);
          placed();
          await committed;
        },
        { timeout: 20_000 }
      );
      await filePlaced;

      let released = false;
      const release = db.contentBlobs
        .releaseStaged(failed)
        .finally(() => (released = true));
      await new Promise((r) => setTimeout(r, 300));
      const releasedUnderUpload = released;
      commit();
      await upload;
      await release;

      expect(releasedUnderUpload).toBe(false);
      expect(await exists(creating.fsPath)).toBe(true);
      await prisma.contentBlob.delete({ where: { hash: creating.hash } });
      await fs.rm(creating.fsPath, { force: true });
    }
  );
});
