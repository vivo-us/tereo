// @module-tag unit
// @module-tag webhooks
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import path from "path";
import {
  RENAMED_BUCKETS,
  RENAMED_EVENT_TYPES,
} from "../../definitions/renamedEventTypes.js";

// Core's event types and buckets moved under `tereo` with no alias: an old
// name left in the code would emit an event `emitTx` refuses or write to a
// bucket core no longer declares. Only the rename table may name them.
const SRC = fileURLToPath(new URL("../..", import.meta.url));

const listTs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "tests" ? [] : listTs(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });

const OLD = [
  ...Object.keys(RENAMED_EVENT_TYPES),
  ...Object.keys(RENAMED_BUCKETS),
];
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
const OLD_LITERAL = new RegExp(`["'\`](${OLD.map(escape).join("|")})["'\`]`);
// A name built in a template: \`webhook.endpoint.${action}\`.
const OLD_AREAS = [
  ...new Set(
    Object.keys(RENAMED_EVENT_TYPES).map((name) =>
      name.slice(0, name.lastIndexOf("."))
    )
  ),
];
const OLD_TEMPLATE = new RegExp(
  `\`(${OLD_AREAS.map(escape).join("|")})\\.\\$\\{`
);
// A prefix matched in SQL or Prisma: `LIKE 'file-service.%'`,
// `startsWith: "auth.group."`.
const OLD_PREFIXES = [
  ...new Set([
    ...Object.keys(RENAMED_EVENT_TYPES).map((name) => name.split(".")[0]),
    ...OLD_AREAS,
  ]),
];
const OLD_PREFIX = new RegExp(
  `["'\`](${OLD_PREFIXES.map(escape).join("|")})\\.(%|\\*)?["'\`]`
);

describe("event type and bucket names", () => {
  it("no source file names a core event type or bucket by its old name", () => {
    const hits: string[] = [];
    for (const file of listTs(SRC)) {
      const rel = path.relative(SRC, file);
      if (rel === path.join("definitions", "renamedEventTypes.ts")) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (
            OLD_LITERAL.test(line) ||
            OLD_TEMPLATE.test(line) ||
            OLD_PREFIX.test(line)
          ) {
            hits.push(`${rel}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });

  it("no doc, spec, ui or client file names one by its old name", () => {
    const repo = path.resolve(SRC, "../../..");
    const roots = [
      "README.md",
      "CLAUDE.md",
      ".claude/skills",
      "packages/tereo/docs",
      "packages/tereo/openapi",
      "packages/tereo-ui/src",
      "packages/tereo-sdk/README.md",
      "packages/tereo-sdk/docs",
      "packages/tereo-sdk/src",
      "packages/tereo-react/src",
      "packages/tereo-mcp/src",
      "packages/tereo-e2e/src",
    ];
    // Each lists every old name on purpose.
    const allowed = new Set([
      "packages/tereo/openapi/bundled-openapi.yaml",
      "packages/tereo/docs/registry.md",
      "packages/tereo/docs/renamed-event-types.md",
    ]);
    const token = new RegExp(
      `(?<![\\w.$-])(${OLD.map(escape).join("|")})(?![\\w-]|\\.\\w)`
    );
    const files = (rel: string): string[] => {
      const full = path.join(repo, rel);
      try {
        return readdirSync(full, { withFileTypes: true }).flatMap((entry) =>
          entry.name === "node_modules" ? [] : files(path.join(rel, entry.name))
        );
      } catch {
        return /\.(md|ya?ml|ts|tsx|json)$/.test(rel) ? [rel] : [];
      }
    };
    const hits: string[] = [];
    for (const rel of roots.flatMap(files)) {
      if (allowed.has(rel)) continue;
      readFileSync(path.join(repo, rel), "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (token.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });

  it("has the migrations rename exactly the tables, for core's rows only", () => {
    const sql = (name: string) =>
      readFileSync(
        fileURLToPath(
          new URL(
            `../../../prisma/migrations/${name}/migration.sql`,
            import.meta.url
          )
        ),
        "utf8"
      );
    const pairs = (text: string) =>
      Object.fromEntries(
        [...text.matchAll(/\('([^']+)', '(tereo[.-][^']+)'\)/g)].map((m) => [
          m[1],
          m[2],
        ])
      );
    const events = sql("20261202140000_rename_core_event_types");
    const buckets = sql("20261202140100_rename_core_buckets");
    expect(pairs(events)).toEqual(RENAMED_EVENT_TYPES);
    expect(pairs(buckets)).toEqual(RENAMED_BUCKETS);
    for (const text of [events, buckets]) {
      expect(text).toContain(
        `"service_id" = '00000000-0000-7000-8000-000000000002'`
      );
    }
  });
});
