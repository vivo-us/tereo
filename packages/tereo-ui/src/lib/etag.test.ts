import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearEtags, installEtags } from "./etag";

type Sent = { method?: string; url?: string; ifMatch?: string };

const setup = (respond: (sent: Sent) => { status: number; etag?: string }) => {
  const sent: Sent[] = [];
  const onStale = vi.fn();
  const api = axios.create({
    baseURL: "http://core/v1/files",
    adapter: async (config: InternalAxiosRequestConfig) => {
      const request = {
        method: config.method,
        url: config.url,
        ifMatch: config.headers.get("If-Match") as string | undefined,
      };
      sent.push(request);
      const { status, etag } = respond(request);
      const response = {
        data: {},
        status,
        statusText: "",
        headers: etag ? { etag } : {},
        config,
      };
      if (status >= 400) {
        throw new AxiosError("failed", "ERR", config, null, response);
      }
      return response;
    },
  });
  installEtags(api, onStale);
  return { api, sent, onStale };
};

beforeEach(() => clearEtags());

describe("If-Match on updates", () => {
  it("sends the ETag of the version last read", async () => {
    const { api, sent } = setup((s) => ({
      status: 200,
      etag: s.method === "get" ? '"v1"' : '"v2"',
    }));
    await api.get("/buckets/b");
    await api.put("/buckets/b", {});
    expect(sent[1]).toMatchObject({ method: "put", ifMatch: '"v1"' });
  });

  it("uses the parent's ETag for a sub-collection", async () => {
    const { api, sent } = setup(() => ({ status: 200, etag: '"role"' }));
    await api.get("/buckets/b");
    await api.put("/buckets/b/lifecycle", {});
    expect(sent.at(-1)).toMatchObject({ ifMatch: '"role"' });
  });

  it("reads a resource it never read before updating it", async () => {
    const { api, sent } = setup((s) => ({
      status: 200,
      etag: s.method === "get" ? '"fresh"' : undefined,
    }));
    await api.patch("/buckets/b/shares/by-id/s", {});
    expect(sent.map((s) => s.method)).toEqual(["get", "patch"]);
    expect(sent[1].ifMatch).toBe('"fresh"');
  });

  it("keeps an If-Match the caller set, and leaves uploads alone", async () => {
    const { api, sent } = setup(() => ({ status: 200, etag: '"x"' }));
    await api.get("/buckets/b");
    await api.put("/buckets/b", {}, { headers: { "If-Match": "*" } });
    await api.put("/buckets/b/objects/a.txt", {});
    expect(sent[1].ifMatch).toBe("*");
    expect(sent[2].ifMatch).toBeUndefined();
  });

  it("refreshes and warns on a 412", async () => {
    const { api, onStale } = setup((s) => ({
      status: s.method === "get" ? 200 : 412,
      etag: '"old"',
    }));
    await api.get("/buckets/b");
    await expect(api.put("/buckets/b", {})).rejects.toBeInstanceOf(AxiosError);
    expect(onStale).toHaveBeenCalledTimes(1);
  });
});
