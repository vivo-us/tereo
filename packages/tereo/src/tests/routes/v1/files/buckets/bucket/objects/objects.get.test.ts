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

describe("GET /v1/files/buckets/:name/objects sorted by sizeBytes", () => {
  let token: string;
  let bucket: string;
  let big: string;
  let ties: string[];

  beforeAll(async () => {
    token = await getTestAccessToken();
    bucket = (await createTestBucket(token, { policy: "private" })).name;
    const upload = async (key: string, body: string) =>
      (
        await uploadTestObject(
          token,
          bucket,
          key,
          createTestFile(body, key, "text/plain")
        )
      ).id as string;
    big = await upload("big.txt", "xxxx");
    ties = [];
    for (const key of ["t1.txt", "t2.txt", "t3.txt"]) {
      ties.push(await upload(key, "yy"));
    }
  });

  afterAll(async () => {
    await cleanupTestEntities();
  });

  const page = async (cursor?: string) => {
    const res = await axios.get(`${BASE_URL}/buckets/${bucket}/objects`, {
      headers: { Authorization: `Bearer ${token}` },
      params: { sort: "sizeBytes", sortDir: "desc", limit: 1, cursor },
    });
    expect(res.status).toBe(HTTP_STATUS.OK);
    return res.data as {
      data: { id: string }[];
      hasMore: boolean;
      nextCursor: string | null;
      prevCursor: string | null;
    };
  };

  it("breaks ties by id ascending, reading forward and back", async () => {
    const expected = [big, ...[...ties].sort()];
    const forward: string[] = [];
    let current = await page();
    forward.push(...current.data.map((o) => o.id));
    while (current.nextCursor) {
      current = await page(current.nextCursor);
      forward.push(...current.data.map((o) => o.id));
    }
    expect(forward).toEqual(expected);

    const backward: string[] = [...current.data.map((o) => o.id)];
    while (current.prevCursor) {
      current = await page(current.prevCursor);
      backward.unshift(...current.data.map((o) => o.id));
    }
    expect(backward).toEqual(expected);
  });

  it("leads an empty previous page back to the rows it was read from", async () => {
    const [firstTie] = [...ties].sort();
    const second = await page((await page()).nextCursor!);
    expect(second.data.map((o) => o.id)).toEqual([firstTie]);
    const del = await axios.delete(
      `${BASE_URL}/buckets/${bucket}/objects/by-id/${big}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        validateStatus: () => true,
      }
    );
    expect(del.status).toBe(HTTP_STATUS.NO_CONTENT);

    const empty = await page(second.prevCursor!);
    expect(empty).toMatchObject({ data: [], hasMore: true, prevCursor: null });
    const back = await page(empty.nextCursor!);
    expect(back.data.map((o) => o.id)).toEqual([firstTie]);
  });
});
