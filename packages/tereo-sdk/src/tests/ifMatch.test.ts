import { getGroup, updateGroup } from "../requests/auth/groups/index.js";
import { withIdempotencyKey } from "../utils/tryHandleRequest.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ifMatchHeaders } from "../utils/etag.js";
import { CORE_CLIENT } from "../handler.js";

const { tryHandleRequest } = vi.hoisted(() => ({ tryHandleRequest: vi.fn() }));
vi.mock("../utils/tryHandleRequest.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/tryHandleRequest.js")>()),
  tryHandleRequest,
}));

beforeEach(() => {
  tryHandleRequest.mockReset();
});

describe("If-Match on updates", () => {
  it("sends the ETag the caller passes", async () => {
    tryHandleRequest.mockResolvedValue({ data: { id: "g" }, headers: {} });
    await updateGroup("g", { name: "n" }, { ifMatch: '"t"' });
    expect(tryHandleRequest.mock.calls[0][0].headers).toEqual({
      "If-Match": '"t"',
    });
  });

  it("creates with If-None-Match: * on a PUT that creates", () => {
    expect(ifMatchHeaders({ ifNoneMatch: "*" })).toEqual({
      "If-None-Match": "*",
    });
  });

  it("returns the ETag with the resource", async () => {
    tryHandleRequest.mockResolvedValue({
      data: { id: "g", name: "n" },
      headers: { etag: '"v1"' },
    });
    expect(await getGroup("g")).toEqual({
      id: "g",
      name: "n",
      version: '"v1"',
    });
  });
});

describe("Idempotency-Key on POSTs", () => {
  const base = { clientName: CORE_CLIENT, requestName: "r", url: "/v1/x" };

  it("gives a POST a UUID key", () => {
    const config = withIdempotencyKey({ ...base, method: "POST" });
    expect(
      (config.headers as Record<string, string>)["Idempotency-Key"]
    ).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("gives each call its own key", () => {
    const one = withIdempotencyKey({ ...base, method: "POST" });
    const two = withIdempotencyKey({ ...base, method: "POST" });
    expect(one.headers).not.toEqual(two.headers);
  });

  it("keeps the caller's key", () => {
    const config = withIdempotencyKey({
      ...base,
      method: "POST",
      headers: { "idempotency-key": "mine" },
    });
    expect(config.headers).toEqual({ "idempotency-key": "mine" });
  });

  it("leaves other methods alone", () => {
    const config = { ...base, method: "GET" as const };
    expect(withIdempotencyKey(config)).toBe(config);
  });
});
