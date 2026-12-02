import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";

const uiRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const script = path.join(uiRoot, "scripts/check-routes.mjs");

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

// The real script over a copy of the app's routes plus one extra route. The
// route is assembled at run time so this file never matches the check itself.
const checkWithRoute = (route: string) => {
  dir = mkdtempSync(path.join(tmpdir(), "check-routes-"));
  cpSync(path.join(uiRoot, "src/app"), path.join(dir, "src/app"), {
    recursive: true,
  });
  writeFileSync(
    path.join(dir, "src/app/extra.ts"),
    `export const routes = [{ ${"path"}: "${route}" }];\n`
  );
  return spawnSync(process.execPath, [script, "--root", dir], {
    encoding: "utf8",
  });
};

describe("check-routes", () => {
  it("accepts the app's own routes", () => {
    expect(checkWithRoute("/settings/extra").status).toBe(0);
  });

  it("refuses a route under /scim", () => {
    const result = checkWithRoute("/scim/x");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('route "/scim/x"');
  });
});
