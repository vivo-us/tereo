import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import {
  CONNECT_REFUSALS,
  FINAL_CONNECT_REFUSALS,
  TRANSIENT_CONNECT_REFUSALS,
  orgRoom,
  sessionRoom,
  tokenRoom,
  userAccountRoom,
  userFilesRoom,
  userOrgRoom,
  userRoom,
} from "../realtime.js";

describe("realtime room helpers", () => {
  it("name the rooms core emits to", () => {
    expect(userRoom("u1")).toBe("user:u1");
    expect(userAccountRoom("u1")).toBe("user:u1:account");
    expect(userFilesRoom("u1")).toBe("user:u1:files");
    expect(orgRoom("o1")).toBe("org:o1");
    expect(userOrgRoom("u1", "o1")).toBe("user:u1:org:o1");
    expect(sessionRoom("s1")).toBe("session:s1");
    expect(tokenRoom("j1")).toBe("token:j1");
  });
});

describe("connect refusals", () => {
  it("are snake_case codes", () => {
    for (const code of CONNECT_REFUSALS) {
      expect(code).toMatch(/^[a-z]+(_[a-z]+)*$/);
    }
  });

  it("are either transient, final or answered with a refresh, never two", () => {
    for (const code of TRANSIENT_CONNECT_REFUSALS) {
      expect(FINAL_CONNECT_REFUSALS).not.toContain(code);
    }
  });

  it("import nothing, so a browser can load them alone", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../realtime.ts", import.meta.url)),
      "utf8"
    );
    expect(source).not.toMatch(/^import /m);
  });
});
