import type { CoreClientOptions } from "../coreClient.js";
import type { SqlClient } from "../types/outbox.js";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import RedisMock from "ioredis-mock";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

export interface FakeSqlClient extends SqlClient {
  /** Runs `fn` with this client as the transaction; nothing is rolled back. */
  $transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
  /** Every statement run, in order. */
  statements: Array<{ sql: string; values: unknown[] }>;
}

export interface FakeCore {
  url: string;
  /** Spread into `createCoreClient`: core's URL, credentials and a Redis stand-in. */
  options: Pick<
    CoreClientOptions,
    "url" | "clientId" | "clientSecret" | "requestHandlerKey" | "redis"
  >;
  /** For `outbox: { db: fake.db, dispatch: false }`. */
  db: FakeSqlClient;
  /** Every request the fake answered, in order. */
  requests: Array<{ method: string; path: string; body: unknown }>;
  close(): Promise<void>;
}

export interface FakeCoreOptions {
  /** The permissions introspection reports for any bearer token. */
  permissions?: string[];
}

const USER_ID = "0193a000-0000-7000-8000-000000000001";

const readBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const send = (
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};

type Answer = [number, unknown, Record<string, string>?];

/** A bucket as the fake keeps it: any name exists, private and empty. */
const newBucket = (name: string) => ({
  id: 1,
  name,
  description: null as string | null,
  policy: "private",
  currentUsageBytes: "0",
  versioningEnabled: false,
  autoThumbnails: false,
  corsConfig: null,
  rateLimitConfig: null,
  createdBy: USER_ID,
  ownerId: USER_ID,
  organizationId: null,
  serviceId: null,
  missingSince: null,
  retiredAt: null,
  coreManaged: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

/**
 * An in-process stand-in for core, for tests and examples that run without
 * one: it answers the calls the SDK makes to start, token introspection,
 * file uploads, reading and updating buckets (with ETags; any name exists)
 * and notifications, and 501 for anything else, naming the path. Redis is
 * `ioredis-mock`.
 */
export const startFakeCore = async (
  options: FakeCoreOptions = {}
): Promise<FakeCore> => {
  const requests: FakeCore["requests"] = [];
  const buckets = new Map<
    string,
    { bucket: ReturnType<typeof newBucket>; version: number }
  >();
  let url = "";

  const bucketAt = (name: string) => {
    let entry = buckets.get(name);
    if (!entry)
      buckets.set(name, (entry = { bucket: newBucket(name), version: 1 }));
    return entry;
  };

  const route = (
    method: string,
    path: string,
    body: unknown,
    headers: IncomingMessage["headers"]
  ): Answer => {
    const now = Math.floor(Date.now() / 1000);
    if (method === "POST" && path === "/oauth/token") {
      return [
        200,
        { access_token: randomUUID(), token_type: "Bearer", expires_in: 3600 },
      ];
    }
    if (method === "POST" && path === "/oauth/introspect") {
      return [
        200,
        {
          active: true,
          iss: url,
          sub: USER_ID,
          user_id: USER_ID,
          exp: now + 3600,
          iat: now,
          jti: randomUUID(),
          scope: "",
          client_id: "app",
          permissions: options.permissions ?? [],
        },
      ];
    }
    if (
      method === "GET" &&
      path === "/.well-known/oauth-authorization-server"
    ) {
      return [
        200,
        {
          issuer: url,
          authorization_endpoint: `${url}/oauth/authorize`,
          token_endpoint: `${url}/oauth/token`,
          introspection_endpoint: `${url}/oauth/introspect`,
          response_types_supported: ["code"],
        },
      ];
    }
    const object = path.match(/^\/v1\/files\/buckets\/[^/]+\/objects\/(.+)$/);
    if (method === "PUT" && object) {
      return [
        201,
        {
          id: randomUUID(),
          key: decodeURIComponent(object[1]),
          contentType: "application/octet-stream",
          sizeBytes: "0",
          etag: randomUUID(),
          tags: [],
          createdAt: new Date().toISOString(),
        },
      ];
    }
    const bucketName = path.match(/^\/v1\/files\/buckets\/([^/]+)$/);
    if (bucketName && (method === "GET" || method === "PUT")) {
      const entry = bucketAt(decodeURIComponent(bucketName[1]));
      if (method === "PUT") {
        const ifMatch = headers["if-match"];
        if (!ifMatch || ifMatch === "*") {
          return [428, { error: "precondition_required" }];
        }
        if (ifMatch !== `"${entry.version}"`) {
          return [412, { error: "precondition_failed" }];
        }
        Object.assign(entry.bucket, body, {
          updatedAt: new Date().toISOString(),
        });
        entry.version++;
      }
      return [200, entry.bucket, { etag: `"${entry.version}"` }];
    }
    if (method === "POST" && path === "/v1/notifications") {
      return [202, { id: randomUUID(), status: "pending" }];
    }
    const notification = path.match(/^\/v1\/notifications\/([^/]+)$/);
    if (method === "GET" && notification) {
      return [
        200,
        {
          id: notification[1],
          channel: "email",
          status: "sent",
          deliveries: [],
        },
      ];
    }
    return [
      501,
      { error: "not_implemented", error_description: `${method} ${path}` },
    ];
  };

  const server = createServer((req, res) => {
    void readBody(req).then((body) => {
      const method = req.method ?? "GET";
      const path = new URL(req.url ?? "/", "http://fake").pathname;
      requests.push({ method, path, body });
      const [status, payload, headers] = route(method, path, body, req.headers);
      send(res, status, payload, headers);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const redis = new RedisMock() as unknown as Redis;
  const statements: FakeSqlClient["statements"] = [];
  const db: FakeSqlClient = {
    statements,
    async $executeRawUnsafe(sql: string, ...values: unknown[]) {
      statements.push({ sql, values });
      return 1;
    },
    async $queryRawUnsafe<T>(sql: string, ...values: unknown[]) {
      statements.push({ sql, values });
      return [] as T;
    },
    $transaction: (fn) => fn(db),
  };

  let closing: Promise<void> | undefined;
  return {
    url,
    options: {
      url,
      clientId: "fake-client",
      clientSecret: "fake-secret",
      requestHandlerKey: "f".repeat(64),
      redis,
    },
    db,
    requests,
    close: () =>
      (closing ??= (async () => {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
          server.closeAllConnections();
        });
        await redis.quit().catch(() => undefined);
      })()),
  };
};
