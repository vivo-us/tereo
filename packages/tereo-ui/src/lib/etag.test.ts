import type { InternalAxiosRequestConfig } from "axios";
import { describe, expect, it, vi } from "vitest";
import axios, { AxiosError } from "axios";
import {
  etagOf,
  ifMatch,
  IF_ABSENT,
  installConflictHandler,
  isConflict,
  sameVersion,
  versioned,
} from "./etag";

describe("versioned reads", () => {
  it("keeps the response's ETag on its data, out of its fields", () => {
    const data = versioned({ data: { id: "s1" }, headers: { etag: '"v1"' } });
    expect(etagOf(data)).toBe('"v1"');
    expect(Object.keys(data)).toEqual(["id"]);
    expect(JSON.stringify(data)).toBe('{"id":"s1"}');
  });

  it("compares versions by ETag", () => {
    const a = versioned({ data: { n: 1 }, headers: { etag: '"v1"' } });
    const b = versioned({ data: { n: 1 }, headers: { etag: '"v1"' } });
    const c = versioned({ data: { n: 2 }, headers: { etag: '"v2"' } });
    expect(sameVersion(a, b)).toBe(true);
    expect(sameVersion(a, c)).toBe(false);
  });
});

describe("ifMatch", () => {
  it("sends the ETag it is given", () => {
    expect(ifMatch('"v1"').headers).toEqual({ "If-Match": '"v1"' });
  });

  it("creates only while absent with If-None-Match: *", () => {
    expect(ifMatch(IF_ABSENT).headers).toEqual({ "If-None-Match": "*" });
  });

  it("refuses an update without one in development", () => {
    expect(() => ifMatch(undefined)).toThrow(/without the ETag/);
  });
});

describe("installConflictHandler", () => {
  const client = (status: number, code = "precondition_failed") => {
    const api = axios.create({
      adapter: async (config: InternalAxiosRequestConfig) => {
        const response = {
          data: { error: code },
          status,
          statusText: "",
          headers: {},
          config,
        };
        if (status >= 400) {
          throw new AxiosError("failed", "ERR", config, null, response);
        }
        return response;
      },
    });
    const onStale = vi.fn();
    installConflictHandler(api, onStale);
    return { api, onStale };
  };

  it("reports a stale update's 412 and still rejects", async () => {
    const { api, onStale } = client(412);
    const error = await api
      .patch("/x", {}, ifMatch('"v1"'))
      .catch((e: unknown) => e);
    expect(isConflict(error)).toBe(true);
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  it("leaves a 412 from another precondition alone", async () => {
    const { api, onStale } = client(412);
    // A conditional upload: its own If-Match, on the object's content.
    await expect(
      api.put("/objects/a.txt", {}, { headers: { "If-Match": "abc" } })
    ).rejects.toBeInstanceOf(AxiosError);
    expect(onStale).not.toHaveBeenCalled();
  });

  it("leaves other failures alone, and reads nothing before a write", async () => {
    const { api, onStale } = client(400);
    await expect(api.patch("/x", {})).rejects.toBeInstanceOf(AxiosError);
    expect(onStale).not.toHaveBeenCalled();
  });
});
