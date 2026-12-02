// @module-tag unit
// @module-tag platform
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";

// Websocket messages leave through the outbox (utils/realtime.ts), sent by the
// worker after commit: only that module, and the websocket server itself,
// reach the emitters.
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const ALLOWED = new Set(["utils/realtime.ts"]);

describe("websocket emitters", () => {
  it("are reached only through utils/realtime.ts", () => {
    const importers = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter(
        (f) =>
          f.endsWith(".ts") &&
          !f.startsWith("tests/") &&
          !f.startsWith("websocket/") &&
          !ALLOWED.has(f)
      )
      .filter((f) =>
        /websocket\/emitters\/(index|permissionEmitters|sessionEmitters|organizationEmitters)\.js/.test(
          readFileSync(`${SRC}/${f}`, "utf8")
        )
      );
    expect(importers).toEqual([]);
  });
});
