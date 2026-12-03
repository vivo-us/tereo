// @module-tag int
// @module-tag notifications
import { getTestPrincipalToken } from "../../../../../support/principals.js";
import { CORE_URL } from "../../../../../support/coreUrl.js";
import { fetchJson } from "../../../../../support/http.js";
import { describe, it, expect, beforeAll } from "vitest";

const BASE = `${CORE_URL}/v1/admin/notifications`;

let readToken: string;

const api = (
  method: string,
  path: string,
  token: string | null,
  body?: unknown
) => fetchJson(method, `${BASE}${path}`, token, body);

beforeAll(async () => {
  readToken = await getTestPrincipalToken({
    permissions: ["tereo.notifications.deliveries.read"],
  });
});

describe("GET /v1/admin/notifications/channels", () => {
  describe("channels", () => {
    it("lists email with JSON schemas of its settings and secrets", async () => {
      const res = await api("GET", "/channels", readToken);
      expect(res.status).toBe(200);
      const email = res.body.data.find(
        (c: { channel: string }) => c.channel === "email"
      );
      expect(email.settingsSchema.type).toBe("object");
      expect(email.settingsSchema.properties).toHaveProperty("host");
      expect(email.secretsSchema.properties).toHaveProperty("password");
    });

    it("answers a page of the channels, with their total", async () => {
      const res = await api("GET", "/channels?includeTotal=true", readToken);
      expect(res.body).toMatchObject({
        hasMore: false,
        limit: 50,
        nextCursor: null,
        prevCursor: null,
        total: res.body.data.length,
      });
      expect("total" in (await api("GET", "/channels", readToken)).body).toBe(
        false
      );
      const first = await api("GET", "/channels?limit=1", readToken);
      expect(first.body.data).toHaveLength(1);
      expect(first.body.data[0].channel).toBe("email");
      expect((await api("GET", "/channels?limit=201", readToken)).status).toBe(
        400
      );
    });

    it("refuses a cursor from another list", async () => {
      const connections = await api("GET", "/connections?limit=1", readToken);
      const cursor = connections.body.nextCursor ?? "e30.x";
      const res = await api(
        "GET",
        `/channels?cursor=${encodeURIComponent(cursor)}`,
        readToken
      );
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalid_cursor");
    });
  });
});
