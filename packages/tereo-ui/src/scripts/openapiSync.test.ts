import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { parse } from "yaml";
import path from "node:path";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

// Vitest runs from the package root.
const script = path.resolve(process.cwd(), "scripts/openapi-sync.mjs");

const SPEC = `openapi: 3.1.0
info:
  title: Sample
  version: 1.0.0
paths:
  /health:
    get:
      responses:
        "200":
          description: ok
`;

describe("openapi-sync", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "openapi-sync-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes the spec as YAML and as JSON with the same content", () => {
    const source = path.join(dir, "bundled-openapi.yaml");
    const outDir = path.join(dir, "out");
    writeFileSync(source, SPEC);

    execFileSync("node", [script, "--source", source, "--out-dir", outDir]);

    const yaml = readFileSync(path.join(outDir, "tereo.yaml"), "utf8");
    const json = readFileSync(path.join(outDir, "tereo.json"), "utf8");
    expect(yaml).toBe(SPEC);
    expect(JSON.parse(json)).toEqual(parse(SPEC));
  });

  it("only warns when the source is missing, and writes nothing", () => {
    const outDir = path.join(dir, "out");
    const result = spawnSync("node", [
      script,
      "--source",
      path.join(dir, "missing.yaml"),
      "--out-dir",
      outDir,
    ]);

    expect(result.status).toBe(0);
    expect(result.stderr.toString()).toContain("not found");
    expect(existsSync(outDir)).toBe(false);
  });
});
