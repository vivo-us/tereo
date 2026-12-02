import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { describe, expect, it, vi } from "vitest";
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
    expect(ifMatch('"v1"')).toEqual({ headers: { "If-Match": '"v1"' } });
  });

  it("creates only while absent with If-None-Match: *", () => {
    expect(ifMatch(IF_ABSENT)).toEqual({ headers: { "If-None-Match": "*" } });
  });

  it("refuses an update without one in development", () => {
    expect(() => ifMatch(undefined)).toThrow(/without the ETag/);
  });
});

describe("installConflictHandler", () => {
  const client = (status: number) => {
    const api = axios.create({
      adapter: async (config: InternalAxiosRequestConfig) => {
        const response = {
          data: {},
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

  it("reports a 412 and still rejects", async () => {
    const { api, onStale } = client(412);
    const error = await api.patch("/x", {}).catch((e: unknown) => e);
    expect(isConflict(error)).toBe(true);
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  it("leaves other failures alone, and reads nothing before a write", async () => {
    const { api, onStale } = client(400);
    await expect(api.patch("/x", {})).rejects.toBeInstanceOf(AxiosError);
    expect(onStale).not.toHaveBeenCalled();
  });
});
