// @module-tag int
// @module-tag platform
// @module-tag slow
import { runScript, scratchDatabaseBefore } from "../../support/migrations.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import type pg from "pg";

// Parts staged before parts were always bound to their upload cannot be
// decrypted without the legacy no-AAD path: the migration aborts the open
// uploads that hold one, and drops the column.

const MIGRATION = "20261207190221_multipart_parts_always_bound";
const SYSTEM_USER = "00000000-0000-7000-8000-000000000001";

describe(`migration ${MIGRATION}`, () => {
  let scratch: pg.Client;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ client: scratch, close } = await scratchDatabaseBefore(MIGRATION));
  }, 60_000);

  afterAll(async () => {
    await close?.();
  });

  it("aborts open uploads holding an unbound part, and nothing else", async () => {
    const { rows } = await scratch.query<{ id: number }>(
      `INSERT INTO "files"."buckets" ("name", "created_by", "owner_id", "updated_at")
       VALUES ('b', $1::uuid, $1::uuid, now()) RETURNING "id"`,
      [SYSTEM_USER]
    );
    const bucketId = rows[0].id;
    const upload = async (completed = false, aborted = false) => {
      const id = randomUUID();
      await scratch.query(
        `INSERT INTO "files"."multipart_uploads"
           ("id", "bucket_id", "object_key", "content_type", "wrapped_staging_dek",
            "staging_dek_master_key_version", "created_by", "expires_at",
            "completed_at", "aborted_at")
         VALUES ($1::uuid, $2, $3, 'text/plain', '\\x00', 1, $4::uuid,
                 now() + interval '1 day',
                 CASE WHEN $5 THEN now() END, CASE WHEN $6 THEN now() END)`,
        [id, bucketId, id, SYSTEM_USER, completed, aborted]
      );
      return id;
    };
    const part = (uploadId: string, bound: boolean) =>
      scratch.query(
        `INSERT INTO "files"."multipart_parts"
           ("upload_id", "part_number", "size_bytes", "etag", "fs_path", "aad_bound")
         VALUES ($1::uuid, 1, 1, 'e', 'p', $2)`,
        [uploadId, bound]
      );

    const unbound = await upload();
    await part(unbound, false);
    const bound = await upload();
    await part(bound, true);
    const completedUnbound = await upload(true);
    await part(completedUnbound, false);

    await runScript(scratch, MIGRATION);

    const { rows: after } = await scratch.query<{
      id: string;
      aborted: boolean;
    }>(
      `SELECT "id", "aborted_at" IS NOT NULL AS aborted
       FROM "files"."multipart_uploads" WHERE "id" = ANY($1::uuid[])`,
      [[unbound, bound, completedUnbound]]
    );
    const aborted = (id: string) => after.find((r) => r.id === id)?.aborted;
    expect(aborted(unbound)).toBe(true);
    expect(aborted(bound)).toBe(false);
    expect(aborted(completedUnbound)).toBe(false);
    const { rows: columns } = await scratch.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'files' AND table_name = 'multipart_parts'
         AND column_name = 'aad_bound'`
    );
    expect(columns).toHaveLength(0);
  });
});
