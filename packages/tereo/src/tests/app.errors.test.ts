// @module-tag int
// @module-tag platform
import { getTestPrincipalToken } from "./support/principals.js";
import { MAX_PATH_BYTES } from "../middleware/uriLength.js";
import { beforeAll, describe, expect, it } from "vitest";
import { CORE_URL } from "./support/coreUrl.js";

const expectRequestId = async (res: Response) => {
  const body = (await res.json()) as Record<string, unknown>;
  expect(body.request_id).toBeTypeOf("string");
  expect(body.request_id).toBe(res.headers.get("x-request-id"));
  return body;
};

describe("error bodies carry the request id", () => {
  let token: string;

  beforeAll(async () => {
    token = await getTestPrincipalToken({ permissions: ["tereo.admin"] });
  });

  it("on a validation error, beside its issues", async () => {
    const res = await fetch(`${CORE_URL}/v1/admin/users/not-a-uuid`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(400);
    expect(await expectRequestId(res)).toHaveProperty("issues");
  });

  it("on an unknown route", async () => {
    const res = await fetch(`${CORE_URL}/v1/nope`);
    expect(res.status).toBe(404);
    await expectRequestId(res);
  });

  it("on an over-long URL, refused before routing", async () => {
    const res = await fetch(`${CORE_URL}/v1/${"a".repeat(MAX_PATH_BYTES)}`);
    expect(res.status).toBe(414);
    await expectRequestId(res);
  });

  it("on a body over the limit", async () => {
    const res = await fetch(`${CORE_URL}/v1/admin/roles`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name: "x".repeat(2 * 1024 * 1024) }),
    });
    expect(res.status).toBe(413);
    await expectRequestId(res);
  });
});

describe("protocol error bodies keep their RFC shape", () => {
  it("the token endpoint (RFC 6749)", async () => {
    const res = await fetch(`${CORE_URL}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "",
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toHaveProperty("error");
    expect(body).not.toHaveProperty("request_id");
  });

  it("SCIM (RFC 7644)", async () => {
    const res = await fetch(`${CORE_URL}/scim/v2/Users`, {
      headers: { Authorization: "Bearer not-a-scim-token" },
    });
    expect(res.status).toBe(401);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toHaveProperty("schemas");
    expect(body).not.toHaveProperty("request_id");
  });
});
