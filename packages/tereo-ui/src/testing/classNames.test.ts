import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import path from "node:path";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|css)$/.test(entry.name) ? [full] : [];
  });

// kosmeo-ui's classes start `k-`, this app's own start `t-`. Anything else is
// a class from the old component library that styles nothing now.
const stale = new RegExp(`\\b${"v"}-[a-z]`);

describe("class names", () => {
  it("uses no class from the old v- prefix", () => {
    const hits = sourceFiles(src).flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          stale.test(line) ? [`${path.relative(src, file)}:${i + 1}`] : []
        )
    );
    expect(hits).toEqual([]);
  });
});
