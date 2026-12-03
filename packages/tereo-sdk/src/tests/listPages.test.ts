import { listBucketPermissions } from "../requests/files/permissions/index.js";
import { listObjectPrefixes } from "../requests/files/prefixes/index.js";
import { listObjectVersions } from "../requests/files/versions/index.js";
import { listUserReports } from "../requests/auth/users/index.js";
import { listBuckets } from "../requests/files/buckets/index.js";
import { listObjects } from "../requests/files/objects/index.js";
import { listShares } from "../requests/files/shares/index.js";
import { listGuests } from "../requests/auth/guests/index.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAllPages, toListPage } from "../utils/pages.js";
import {
  getEntriesByEntity,
  listEntries,
} from "../requests/audit/entries/index.js";
import {
  listGroupMembers,
  listGroups,
  listUserGroups,
} from "../requests/auth/groups/index.js";

const { tryHandleRequest } = vi.hoisted(() => ({ tryHandleRequest: vi.fn() }));
vi.mock("../utils/tryHandleRequest.js", () => ({ tryHandleRequest }));

beforeEach(() => tryHandleRequest.mockReset());

/** A page from a core that predates `prevCursor`. */
const olderCorePage = {
  data: [{ id: "a" }],
  hasMore: true,
  limit: 1,
  nextCursor: "n",
};

const LISTS: [string, () => Promise<unknown>][] = [
  ["listGroups", () => listGroups()],
  ["listGroupMembers", () => listGroupMembers("g")],
  ["listUserGroups", () => listUserGroups("u")],
  ["listUserReports", () => listUserReports("u")],
  ["listGuests", () => listGuests({})],
  ["listEntries", () => listEntries({})],
  ["getEntriesByEntity", () => getEntriesByEntity("T", "e")],
  ["listBuckets", () => listBuckets()],
  ["listObjects", () => listObjects("b")],
  ["listObjectPrefixes", () => listObjectPrefixes("b")],
  ["listObjectVersions", () => listObjectVersions("b", "o")],
  ["listBucketPermissions", () => listBucketPermissions("b")],
  ["listShares", () => listShares("b")],
];

describe("list pages", () => {
  it.each(LISTS)(
    "%s answers prevCursor null when core leaves it out",
    async (_name, list) => {
      tryHandleRequest.mockResolvedValue({ data: olderCorePage });
      expect(await list()).toEqual({ ...olderCorePage, prevCursor: null });
    }
  );

  it.each(LISTS)("%s passes core's prevCursor through", async (_name, list) => {
    tryHandleRequest.mockResolvedValue({
      data: { ...olderCorePage, prevCursor: "p" },
    });
    expect(await list()).toMatchObject({ prevCursor: "p" });
  });

  it("toListPage keeps every other field", () => {
    const page = { ...olderCorePage, total: 3 };
    expect(toListPage(page)).toEqual({
      ...olderCorePage,
      total: 3,
      prevCursor: null,
    });
  });
});

describe("list totals", () => {
  it.each(LISTS)("%s passes core's total through", async (_name, list) => {
    tryHandleRequest.mockResolvedValue({
      data: { ...olderCorePage, prevCursor: null, total: 7 },
    });
    expect(await list()).toMatchObject({ total: 7 });
  });

  it("sends includeTotal on the requests that take a query", async () => {
    tryHandleRequest.mockResolvedValue({ data: olderCorePage });
    await listGroups({ includeTotal: true });
    await listBuckets({ includeTotal: true });
    await listObjects("b", { includeTotal: true });
    await listUserReports("u", { includeTotal: true });
    for (const [config] of tryHandleRequest.mock.calls) {
      expect(config.params).toMatchObject({ includeTotal: true });
    }
  });
});

describe("readAllPages", () => {
  it("follows nextCursor and drops a row repeated on a later page", async () => {
    const pages = [
      { data: [{ id: "a" }, { id: "b" }], hasMore: true, nextCursor: "n" },
      { data: [{ id: "b" }, { id: "c" }], hasMore: false, nextCursor: null },
    ];
    const read = vi.fn(async () => pages.shift()!);
    expect(await readAllPages(read)).toEqual([
      { id: "a" },
      { id: "b" },
      { id: "c" },
    ]);
    expect(read.mock.calls).toEqual([
      [{ limit: 200, cursor: undefined }],
      [{ limit: 200, cursor: "n" }],
    ]);
  });
});
