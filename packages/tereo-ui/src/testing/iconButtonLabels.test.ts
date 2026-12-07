import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import path from "node:path";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return full.endsWith(".tsx") && !full.includes(".test.") ? [full] : [];
  });

/** The opening tags of `<IconButton`, up to the `>` that ends the tag. */
const iconButtonTags = (source: string) => {
  const tags: { text: string; line: number; selfClosing: boolean }[] = [];
  for (const match of source.matchAll(/<IconButton\b/g)) {
    let depth = 0;
    let end = match.index + match[0].length;
    for (; end < source.length; end++) {
      const c = source[end];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0 && source[end - 1] !== "=") break;
    }
    const text = source.slice(match.index, end + 1);
    tags.push({
      text,
      line: source.slice(0, match.index).split("\n").length,
      selfClosing: text.endsWith("/>"),
    });
  }
  return tags;
};

describe("icon buttons", () => {
  it("carry an aria-label unless they hold text: an icon alone names nothing", () => {
    const unlabelled = sourceFiles(SRC).flatMap((file) =>
      iconButtonTags(readFileSync(file, "utf8"))
        .filter((t) => t.selfClosing && !t.text.includes("aria-label"))
        .map((t) => `${path.relative(SRC, file)}:${t.line}`)
    );
    expect(unlabelled).toEqual([]);
  });
});
