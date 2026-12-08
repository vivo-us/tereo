// @module-tag unit
// @module-tag platform
/**
 * The check that responses the int suite triggers match the
 * bundled OpenAPI: operation matching, schema validation and recording, over
 * a small inline spec and a loopback app the test opens and closes.
 */
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "fs";
import { spec as bundled } from "../support/pure/openapiLists.js";
import { afterEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "net";
import type { Server } from "http";
import express from "express";
import { tmpdir } from "os";
import path from "path";
import {
  checkResponses,
  conformanceFailure,
  defaultConformanceLog,
  installResponseRecorder,
  matchOperation,
  startConformanceLog,
  writeConformanceReport,
  type RecordedResponse,
} from "../support/pure/openapiConformance.js";

const spec = {
  openapi: "3.1.0",
  paths: {
    "/v1/users/{id}": {
      get: {
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/User" },
              },
            },
          },
        },
      },
    },
    "/v1/buckets/{name}/objects/{objectKey}": {
      put: { responses: { "200": { description: "stored" } } },
    },
    "/v1/buckets/{name}/objects": {
      get: { responses: { "200": { description: "list" } } },
    },
    "/v1/users/me": {
      get: {
        responses: {
          "200": {
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["me"],
                  properties: { me: { type: "boolean" } },
                },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      User: {
        type: "object",
        required: ["id", "email"],
        properties: { id: { type: "string" }, email: { type: "string" } },
      },
    },
  },
};

const response = (over: Partial<RecordedResponse>): RecordedResponse => ({
  method: "get",
  route: "/v1/users/:userId",
  status: 200,
  body: { id: "u1", email: "a@b.c" },
  ...over,
});

describe("matchOperation", () => {
  it("matches an Express template to the spec path whatever the param names", () => {
    expect(matchOperation(spec, "GET", "/v1/users/:userId")?.path).toBe(
      "/v1/users/{id}"
    );
  });

  it("prefers a static segment over a parameter", () => {
    expect(matchOperation(spec, "get", "/v1/users/me")?.path).toBe(
      "/v1/users/me"
    );
  });

  it("lets a final parameter take the rest of a path whose key has slashes", () => {
    expect(
      matchOperation(spec, "put", "/v1/buckets/b1/objects/docs/a/b.txt")?.path
    ).toBe("/v1/buckets/{name}/objects/{objectKey}");
  });

  it("prefers an exact-length match over a final parameter taking more", () => {
    expect(matchOperation(spec, "get", "/v1/buckets/b1/objects")?.path).toBe(
      "/v1/buckets/{name}/objects"
    );
  });

  it("ignores case and a trailing slash, as Express routes do", () => {
    expect(matchOperation(spec, "get", "/V1/Users/ME/")?.path).toBe(
      "/v1/users/me"
    );
  });

  it("returns null for a route the spec does not document", () => {
    expect(matchOperation(spec, "get", "/v1/nothing")).toBeNull();
  });
});

describe("checkResponses", () => {
  it("reports nothing for a conforming body, through a $ref", () => {
    expect(checkResponses(spec, [response({})])).toEqual([]);
  });

  it("reports a missing required property as a schema mismatch", () => {
    const [finding] = checkResponses(spec, [response({ body: { id: "u1" } })]);
    expect(finding).toMatchObject({
      method: "get",
      path: "/v1/users/{id}",
      status: 200,
      kind: "schema-mismatch",
      count: 1,
    });
    expect(finding.errors?.join(" ")).toContain("email");
  });

  it("reports a wrong type as a schema mismatch", () => {
    const [finding] = checkResponses(spec, [
      response({ body: { id: 1, email: "a@b.c" } }),
    ]);
    expect(finding.kind).toBe("schema-mismatch");
    expect(finding.errors?.join(" ")).toContain("/id");
  });

  it("reports a status the operation does not document", () => {
    expect(checkResponses(spec, [response({ status: 409 })])).toEqual([
      expect.objectContaining({ kind: "undocumented-status", status: 409 }),
    ]);
  });

  it("reports a route with no operation", () => {
    expect(checkResponses(spec, [response({ route: "/v1/nothing" })])).toEqual([
      expect.objectContaining({ kind: "no-operation", path: "/v1/nothing" }),
    ]);
  });

  it("collapses identical findings into one with a count", () => {
    const bad = response({ body: { id: "u1" } });
    expect(checkResponses(spec, [bad, bad])).toEqual([
      expect.objectContaining({ kind: "schema-mismatch", count: 2 }),
    ]);
  });
});

describe("the bundled spec", () => {
  it("compiles every documented response and matches every operation to itself", () => {
    const methods = ["get", "post", "put", "patch", "delete"];
    const responses = Object.entries(
      bundled.paths as Record<string, Record<string, unknown>>
    ).flatMap(([p, item]) =>
      methods
        .filter((m) => item[m])
        .flatMap((m) =>
          Object.keys(
            ((item[m] as { responses?: object }).responses ?? {}) as object
          )
            .filter((status) => /^\d{3}$/.test(status))
            .map((status) => ({
              method: m,
              route: p,
              status: Number(status),
              body: Symbol.for("never-matches") as unknown,
            }))
        )
    );
    expect(responses.length).toBeGreaterThan(200);
    const findings = checkResponses(bundled as never, responses);
    expect(findings.filter((f) => f.kind !== "schema-mismatch")).toEqual([]);
  });
});

describe("conformance log and report", () => {
  it("starts an empty log, creating its directory, even if a previous run left lines", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "conformance-"));
    const file = path.join(dir, "nested", "log.ndjson");
    startConformanceLog(file);
    writeFileSync(file, "stale\n");
    startConformanceLog(file);
    expect(readFileSync(file, "utf8")).toBe("");
  });

  it("writes a report with no responses when the log is missing", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "conformance-"));
    const out = path.join(dir, "report.json");
    writeFileSync(out, JSON.stringify({ responses: 18, findings: [{}] }));
    expect(await writeConformanceReport(path.join(dir, "none"), out)).toEqual(
      []
    );
    expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({
      responses: 0,
      findings: [],
    });
  });
});

describe("installResponseRecorder", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => server?.close(() => done())));

  const start = async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "conformance-"));
    const file = path.join(dir, "log.ndjson");
    const app = express();
    installResponseRecorder(app, file);
    app.get("/v1/users/:userId", (_req, res) => {
      res.status(201).json({ id: "u1", email: "a@b.c" });
    });
    const nested = express.Router();
    nested.get("/", () => {
      throw new Error("boom");
    });
    app.use("/health", nested);
    const protocol = express.Router();
    protocol.post("/token", (_req, res) => {
      res.status(413).json({ error: "payload_too_large" });
    });
    app.use("/oauth", protocol);
    // Answers outside any route, as app.ts's not-found and refusal handlers do.
    app.use("/v1/refused", (_req, res) => {
      res.status(401).json({ error: "invalid_token" });
    });
    app.options("/v1/users/:userId", (_req, res) => {
      res.status(429).json({ error: "rate_limited" });
    });
    app.get("/text", (_req, res) => {
      res.send("x");
    });
    app.delete("/empty", (_req, res) => {
      res.status(204).end();
    });
    app.use(
      (
        _err: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction
      ) => {
        res.status(500).json({ error: "server_error" });
      }
    );
    server = app.listen(0, "127.0.0.1");
    await new Promise((ok) => server!.once("listening", ok));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { base, file };
  };

  it("records one line per JSON response without changing the response", async () => {
    const { base, file } = await start();
    const res = await fetch(`${base}/v1/users/abc`);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "u1", email: "a@b.c" });
    const lines = readFileSync(file, "utf8").trim().split("\n");
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      {
        method: "get",
        route: "/v1/users/:userId",
        status: 201,
        body: { id: "u1", email: "a@b.c" },
      },
    ]);
  });

  it("records the full path when an app-level error handler responds for a nested route", async () => {
    const { base, file } = await start();
    expect((await fetch(`${base}/health?x=1`)).status).toBe(500);
    const [line] = readFileSync(file, "utf8").trim().split("\n");
    expect(JSON.parse(line)).toMatchObject({ route: "/health", status: 500 });
  });

  it("records a response from a route of a router mounted with app.use", async () => {
    const { base, file } = await start();
    expect(
      (await fetch(`${base}/oauth/token`, { method: "POST" })).status
    ).toBe(413);
    const [line] = readFileSync(file, "utf8").trim().split("\n");
    expect(JSON.parse(line)).toMatchObject({
      method: "post",
      route: "/oauth/token",
      status: 413,
    });
  });

  it("records nothing when no route handled the request", async () => {
    const { base, file } = await start();
    expect((await fetch(`${base}/no-such-route`)).status).toBe(404);
    expect((await fetch(`${base}/v1/refused`)).status).toBe(401);
    expect((await fetch(`${base}/oauth/nope`)).status).toBe(404);
    expect(existsSync(file)).toBe(false);
  });

  it("records nothing for a CORS preflight, even one a route answers", async () => {
    const { base, file } = await start();
    expect(
      (await fetch(`${base}/v1/users/abc`, { method: "OPTIONS" })).status
    ).toBe(429);
    expect(existsSync(file)).toBe(false);
  });

  it("records nothing for text and empty responses", async () => {
    const { base, file } = await start();
    expect(await (await fetch(`${base}/text`)).text()).toBe("x");
    expect((await fetch(`${base}/empty`, { method: "DELETE" })).status).toBe(
      204
    );
    expect(existsSync(file)).toBe(false);
  });
});

describe("conformanceFailure", () => {
  it("returns null without findings", () => {
    expect(conformanceFailure([])).toBeNull();
  });

  it("lists each finding with its first errors", () => {
    const message = conformanceFailure([
      {
        method: "get",
        path: "/v1/users/{id}",
        status: 200,
        kind: "schema-mismatch",
        errors: ["/id must be string", "/a x", "/b x", "/c dropped"],
        count: 2,
      },
      {
        method: "post",
        path: "/v1/x",
        status: 418,
        kind: "undocumented-status",
        count: 1,
      },
    ]);
    expect(message).toContain("2 response(s)");
    expect(message).toContain(
      "GET /v1/users/{id} 200 schema-mismatch (x2): /id must be string; /a x; /b x"
    );
    expect(message).not.toContain("dropped");
    expect(message).toContain("POST /v1/x 418 undocumented-status (x1)");
  });
});

describe("defaultConformanceLog", () => {
  it("is per process, under the package's .openapi-conformance", () => {
    expect(defaultConformanceLog("/pkg")).toBe(
      path.join(
        "/pkg",
        ".openapi-conformance",
        `responses-${process.pid}.jsonl`
      )
    );
  });
});
