import fetchAllPages, { fetchAllPagesAtVersion } from "./fetchAllPages";
import { describe, expect, it, vi } from "vitest";
import type { AxiosInstance } from "axios";

const page = (ids: string[], next: string | null, etag?: string) => ({
  data: { data: ids.map((id) => ({ id })), hasMore: !!next, nextCursor: next },
  headers: etag ? { etag } : {},
});

const client = (...pages: ReturnType<typeof page>[]) => {
  const get = vi.fn();
  for (const p of pages) get.mockResolvedValueOnce(p);
  return { axios: { get } as unknown as AxiosInstance, get };
};

describe("fetchAllPages", () => {
  it("follows nextCursor to the last page, 200 rows a page", async () => {
    const { axios, get } = client(page(["a"], "c1"), page(["b"], null));
    expect(await fetchAllPages(axios, "/v1/x", { f: "1" })).toEqual([
      { id: "a" },
      { id: "b" },
    ]);
    expect(get.mock.calls.map(([, config]) => config.params)).toEqual([
      { f: "1", limit: 200 },
      { f: "1", limit: 200, cursor: "c1" },
    ]);
  });
});

describe("fetchAllPages repeats", () => {
  it("drops a row repeated on a later page", async () => {
    const { axios } = client(page(["a", "b"], "c1"), page(["b", "c"], null));
    expect(await fetchAllPages(axios, "/v1/x")).toEqual([
      { id: "a" },
      { id: "b" },
      { id: "c" },
    ]);
  });
});

describe("fetchAllPagesAtVersion", () => {
  it("drops a row repeated on a later page", async () => {
    const { axios } = client(
      page(["a", "b"], "c1", '"1"'),
      page(["b"], null, '"1"')
    );
    expect((await fetchAllPagesAtVersion(axios, "/v1/x")).rows).toEqual([
      { id: "a" },
      { id: "b" },
    ]);
  });

  it("returns every page's rows with their common ETag", async () => {
    const { axios } = client(
      page(["a"], "c1", '"1"'),
      page(["b"], null, '"1"')
    );
    expect(await fetchAllPagesAtVersion(axios, "/v1/x")).toEqual({
      rows: [{ id: "a" }, { id: "b" }],
      etag: '"1"',
    });
  });

  it("reads every page again when the ETag changes between pages", async () => {
    const { axios, get } = client(
      page(["a"], "c1", '"1"'),
      page(["b"], null, '"2"'),
      page(["a"], "c2", '"2"'),
      page(["c"], null, '"2"')
    );
    expect(await fetchAllPagesAtVersion(axios, "/v1/x")).toEqual({
      rows: [{ id: "a" }, { id: "c" }],
      etag: '"2"',
    });
    expect(get.mock.calls.map(([, config]) => config.params)).toEqual([
      { limit: 200 },
      { limit: 200, cursor: "c1" },
      { limit: 200 },
      { limit: 200, cursor: "c2" },
    ]);
  });

  it("gives up when the ETag keeps changing", async () => {
    let n = 0;
    const get = vi.fn(async () => page(["a"], "c", `"${n++}"`));
    await expect(
      fetchAllPagesAtVersion({ get } as unknown as AxiosInstance, "/v1/x")
    ).rejects.toThrow("kept changing");
    expect(get).toHaveBeenCalledTimes(8);
  });
});
