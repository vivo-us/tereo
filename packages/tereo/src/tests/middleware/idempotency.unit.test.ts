// @module-tag unit
// @module-tag platform
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash, createHmac, randomBytes } from "node:crypto";
import express, { type Request, type Response } from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import multer from "multer";

const store = new Map<
  string,
  { requestHash: string; status: number; body: unknown }
>();

vi.mock("../../utils/idempotency.js", async (actual) => ({
  ...(await actual<typeof import("../../utils/idempotency.js")>()),
  withIdempotency: async (
    input: { scope: string; key: string; requestHash: string },
    handler: (persist: unknown) => Promise<{ status: number; body: unknown }>
  ) => {
    const id = `${input.scope}:${input.key}`;
    const stored = store.get(id);
    if (stored) {
      if (stored.requestHash !== input.requestHash) {
        const { IdempotencyKeyReusedError } =
          await import("../../utils/errors.js");
        throw new IdempotencyKeyReusedError("reused");
      }
      return { status: stored.status, body: stored.body, replayed: true };
    }
    const result = await handler(async () => {});
    store.set(id, { requestHash: input.requestHash, ...result });
    return { ...result, replayed: false };
  },
}));

vi.mock("../../middleware/auth.js", () => ({
  validateUser: () => ({ userId: "user-1" }),
}));

const { idempotent, idempotentNoStore } =
  await import("../../middleware/idempotency.js");
const { canonicalJson } = await import("../../utils/idempotency.js");
const { requestHashKey } = await import("../../utils/keys.js");
const { default: env } = await import("../../env.js");

let runs = 0;
let server: Server;
let base: string;

beforeAll(async () => {
  env.AUTH_CODE_HMAC_KEY = randomBytes(32).toString("base64");
  const app = express();
  app.post("/created", express.json(), idempotent, (_req, res) => {
    runs++;
    res.setHeader("Location", `/things/${runs}`);
    res.setHeader("ETag", `"v${runs}"`);
    res.setHeader("Retry-After", "7");
    res.status(201).json({ id: runs });
  });
  app.post("/empty", express.json(), idempotent, (_req, res) => {
    runs++;
    res.status(204).end();
  });
  app.post("/text", express.json(), idempotent, (_req, res) => {
    runs++;
    res.status(200).type("text/csv").send(`a,b\n${runs},2\n`);
  });
  app.post(
    "/upload",
    multer({ storage: multer.memoryStorage() }).single("file"),
    idempotent,
    (_req, res) => {
      runs++;
      res.status(201).json({ run: runs });
    }
  );
  app.post("/secret", express.json(), idempotentNoStore, (req, res) => {
    if (req.body.fail) return res.status(422).json({ error: "refused" });
    runs++;
    res.setHeader("Location", `/secrets/${runs}`);
    res.status(201).json({ id: runs, secret: `s3cret-${runs}` });
  });
  const busy = new Map<string, number>();
  app.post("/busy/:status", express.json(), idempotent, (req, res) => {
    const status = Number(req.params.status);
    const seen = busy.get(req.originalUrl) ?? 0;
    busy.set(req.originalUrl, seen + 1);
    if (seen === 0) {
      res.setHeader("Retry-After", "1");
      return res.status(status).json({ error: "not_now" });
    }
    res.status(201).json({ attempt: seen + 1 });
  });
  app.post("/raw", idempotent, (_req, res) => {
    res.status(200).json({});
  });
  app.use(
    (
      err: { statusCode?: number; code?: string },
      _req: Request,
      res: Response,
      _next: unknown
    ) => {
      res.status(err.statusCode ?? 500).json({ error: err.code });
    }
  );
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server.close());

const post = (path: string, key: string, init: RequestInit = {}) =>
  fetch(`${base}${path}`, {
    method: "POST",
    ...init,
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      ...(init.headers as Record<string, string>),
    },
    body: init.body ?? "{}",
  });

describe("idempotent replays", () => {
  it("keeps Location and ETag", async () => {
    const first = await post("/created", "k-headers");
    const second = await post("/created", "k-headers");
    expect(second.status).toBe(201);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    for (const name of ["location", "etag", "content-type"]) {
      expect(second.headers.get(name)).toBe(first.headers.get(name));
    }
    expect(await second.json()).toEqual(await first.json());
  });

  it("replays a 204 with no body", async () => {
    const before = runs;
    await post("/empty", "k-204");
    const second = await post("/empty", "k-204");
    expect(second.status).toBe(204);
    expect(await second.text()).toBe("");
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(runs).toBe(before + 1);
  });

  it("replays a non-JSON body byte for byte", async () => {
    const first = await post("/text", "k-text");
    const second = await post("/text", "k-text");
    expect(second.headers.get("content-type")).toBe(
      first.headers.get("content-type")
    );
    expect(await second.text()).toBe(await first.text());
  });

  it("counts X-Organization-ID in the request", async () => {
    await post("/created", "k-org", { headers: { "X-Organization-ID": "a" } });
    const other = await post("/created", "k-org", {
      headers: { "X-Organization-ID": "b" },
    });
    expect(other.status).toBe(409);
  });

  it("counts an uploaded file's content in the request", async () => {
    const form = (content: string) => {
      const data = new FormData();
      data.set("file", new Blob([content], { type: "image/png" }), "a.png");
      return data;
    };
    const send = (content: string) =>
      fetch(`${base}/upload`, {
        method: "POST",
        headers: { "Idempotency-Key": "k-upload" },
        body: form(content),
      });
    const first = await send("one");
    const same = await send("one");
    const other = await send("two");
    expect(same.headers.get("idempotent-replayed")).toBe("true");
    expect(await same.json()).toEqual(await first.json());
    expect(other.status).toBe(409);
  });

  it("refuses a key on a body no parser read", async () => {
    const res = await fetch(`${base}/raw`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", "Idempotency-Key": "k-raw" },
      body: "hello",
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("idempotency_unsupported_body");
  });
});

describe("the request hash", () => {
  it("is an HMAC under a server key, not a plain hash of the body", async () => {
    const body = { password: "correct horse battery staple" };
    await post("/created", "k-password", { body: JSON.stringify(body) });
    const request = canonicalJson(["POST", "/created", null, body, []]);
    const { requestHash } = store.get("http:user-1:k-password")!;
    expect(requestHash).not.toBe(
      createHash("sha256").update(request).digest("hex")
    );
    expect(requestHash).toBe(
      createHmac("sha256", requestHashKey()).update(request).digest("hex")
    );
  });
});

describe("an answer that holds only for now", () => {
  it.each([401, 403, 408, 409, 425, 429])(
    "is not stored: a %i lets the retry run",
    async (status) => {
      const key = `k-busy-${status}`;
      const first = await post(`/busy/${status}`, key);
      expect(first.status).toBe(status);
      const retry = await post(`/busy/${status}`, key);
      expect(retry.status).toBe(201);
      expect(retry.headers.get("idempotent-replayed")).toBeNull();
      expect(await retry.json()).toEqual({ attempt: 2 });
    }
  );
});

describe("idempotentNoStore", () => {
  it("sends the secret once and stores no body", async () => {
    const before = runs;
    const first = await post("/secret", "k-secret");
    expect(first.status).toBe(201);
    expect((await first.json()).secret).toBe(`s3cret-${before + 1}`);
    const record = store.get("http:user-1:k-secret");
    expect(record).toMatchObject({ status: 201, body: null });
    expect(JSON.stringify(record)).not.toContain("s3cret");
  });

  it("answers a retry of the same request with 409, not a replay or a second run", async () => {
    await post("/secret", "k-secret-retry");
    const before = runs;
    const retry = await post("/secret", "k-secret-retry");
    expect(retry.status).toBe(409);
    expect(retry.headers.get("idempotent-replayed")).toBeNull();
    expect(retry.headers.get("location")).toBeNull();
    expect((await retry.json()).error).toBe("idempotency_response_not_stored");
    expect(runs).toBe(before);
  });

  it("refuses the key with another request as before", async () => {
    await post("/secret", "k-secret-other");
    const other = await post("/secret", "k-secret-other", {
      body: JSON.stringify({ other: true }),
    });
    expect(other.status).toBe(409);
    expect((await other.json()).error).toBe("idempotency_key_reused");
  });

  it("stores and replays a 4xx, which holds no secret", async () => {
    const body = JSON.stringify({ fail: true });
    const first = await post("/secret", "k-secret-4xx", { body });
    const second = await post("/secret", "k-secret-4xx", { body });
    expect(first.status).toBe(422);
    expect(second.status).toBe(422);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(await second.json()).toEqual({ error: "refused" });
  });
});
