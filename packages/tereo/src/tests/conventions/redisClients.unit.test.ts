// @module-tag unit
// @module-tag platform
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import path from "path";

// Every Redis client gets REDIS_COMMAND_TIMEOUT_MS from utils/redis.ts. Only
// connections that block by design go without: BullMQ workers and the cache
// subscriber (`blockingConnection()`), and the socket.io adapter's subscriber
// (`noCommandTimeout`), whose SUBSCRIBE is never retried if it times out.
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const REDIS_UTILS = "utils/redis.ts";
const NO_TIMEOUT_ALLOWED = new Set(["websocket/index.ts"]);

const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ts") && !f.startsWith("tests/"))
  .map((f) => ({ file: f, text: readFileSync(path.join(SRC, f), "utf8") }));

const filesMatching = (pattern: RegExp) =>
  sources
    .filter(({ file, text }) => file !== REDIS_UTILS && pattern.test(text))
    .map(({ file }) => file);

describe("Redis clients", () => {
  it("are created only in utils/redis.ts", () => {
    expect(filesMatching(/new Redis\(/)).toEqual([]);
  });

  it("are copied only by utils/redis.ts, which sets the timeout", () => {
    expect(filesMatching(/\.duplicate\(/)).toEqual([]);
  });

  it("go without a command timeout only where a command blocks by design", () => {
    expect(
      filesMatching(/noCommandTimeout|commandTimeout:\s*undefined/).filter(
        (file) => !NO_TIMEOUT_ALLOWED.has(file)
      )
    ).toEqual([]);
  });
});
