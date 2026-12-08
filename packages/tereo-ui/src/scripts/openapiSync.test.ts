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
const uiVersion = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")
).version;

// The description is longer than the yaml library's default line width: the
// copy must keep it on one line.
const SPEC = `openapi: 3.1.0
info:
  title: Sample
  version: 1.0.0
  description: A sample spec whose description runs well past eighty characters on a single line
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

  const sync = (...args: string[]) => {
    const source = path.join(dir, "bundled-openapi.yaml");
    const outDir = path.join(dir, "out");
    writeFileSync(source, SPEC);
    execFileSync("node", [
      script,
      "--source",
      source,
      "--out-dir",
      outDir,
      ...args,
    ]);
    return {
      yaml: readFileSync(path.join(outDir, "tereo.yaml"), "utf8"),
      json: readFileSync(path.join(outDir, "tereo.json"), "utf8"),
    };
  };

  it("writes the spec as YAML and as JSON with the same content", () => {
    const { yaml, json } = sync("--version", "1.0.0");

    expect(yaml).toBe(SPEC);
    expect(JSON.parse(json)).toEqual(parse(SPEC));
  });

  it("stamps info.version with the given version in both files", () => {
    const { yaml, json } = sync("--version", "2.3.4-rc.1");

    expect(parse(yaml).info.version).toBe("2.3.4-rc.1");
    expect(JSON.parse(json).info.version).toBe("2.3.4-rc.1");
    expect(yaml).toBe(SPEC.replace("version: 1.0.0", "version: 2.3.4-rc.1"));
  });

  it("stamps the admin UI's own version by default, core's release version", () => {
    const { yaml, json } = sync();

    expect(parse(yaml).info.version).toBe(uiVersion);
    expect(JSON.parse(json).info.version).toBe(uiVersion);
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
