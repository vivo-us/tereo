// @module-tag int
// @module-tag files
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readTotals } from "../../../../../../support/pages.js";
import axios from "axios";
import {
  BASE_URL,
  HTTP_STATUS,
  cleanupTestEntities,
  createTestBucket,
  createTestFile,
  getTestAccessToken,
  uploadTestObject,
} from "../../../../../../support/files.js";

describe("GET /v1/files/buckets/:name/objects and /objects/prefixes with includeTotal", () => {
  let token: string;
  let bucket: string;
  let deletedId: string;

  beforeAll(async () => {
    token = await getTestAccessToken();
    bucket = (await createTestBucket(token, { policy: "private" })).name;
    const auth = { headers: { Authorization: `Bearer ${token}` } };
    await axios.put(
      `${BASE_URL}/buckets/${bucket}`,
      { versioningEnabled: true },
      auth
    );
    // Folder `t/` with two objects and `t/u/` below it; two leaves at the
    // root, one of which is deleted.
    const keys = ["t/a.txt", "t/b.txt", "t/u/c.txt", "d.txt", "gone.txt"];
    const ids: string[] = [];
    for (const [i, key] of keys.entries()) {
      const uploaded = await uploadTestObject(
        token,
        bucket,
        key,
        createTestFile("x".repeat(i + 1), key, "text/plain")
      );
      ids.push(uploaded.id);
    }
    deletedId = ids[4];
    const del = await axios.delete(
      `${BASE_URL}/buckets/${bucket}/objects/by-id/${deletedId}`,
      { ...auth, validateStatus: () => true }
    );
    expect(del.status).toBe(HTTP_STATUS.NO_CONTENT);
  });

  afterAll(async () => {
    await cleanupTestEntities();
  });

  const objects = () => `/v1/files/buckets/${bucket}/objects`;

  it.each([
    ["every live object", {}, 4],
    [
      "a filtered list",
      { "filter[objectKey]": "t/", "filter[objectKey_op]": "startsWith" },
      3,
    ],
    ["the size-sorted list", { sort: "sizeBytes", sortDir: "asc" }, 4],
    ["the deleted objects", { deleted: "true" }, 1],
  ])("counts %s on every page", async (_name, query, expected) => {
    const totals = await readTotals(objects(), token, {
      ...query,
      limit: "1",
    });
    expect(totals).toEqual({
      total: expected,
      nextTotal: expected,
      omittedWithoutFlag: true,
    });
  });

  it.each([
    ["the root: folder t/ and leaf d.txt", "", 2],
    ["t/: folder t/u/ and two leaves", "t/", 3],
    ["an empty prefix", "none/", 0],
  ])("counts the prefix listing's entries under %s", async (_n, prefix, n) => {
    const totals = await readTotals(`${objects()}/prefixes`, token, {
      prefix,
      limit: "1",
    });
    expect(totals).toEqual({
      total: n,
      nextTotal: n,
      omittedWithoutFlag: true,
    });
  });
});
