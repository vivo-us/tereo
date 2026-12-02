// @module-tag unit
// @module-tag auth
import { RENAMED_PERMISSIONS } from "../../definitions/renamedPermissions.js";
import { CORE_SCOPES } from "../../definitions/coreScopes.js";
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import path from "path";

// Core's permissions were renamed to `tereo.<area>.<level>` with no alias, so
// an old name left in the code would refuse everyone. The table itself and
// the migration that applies it are the only places old names may appear.
const SRC = fileURLToPath(new URL("../..", import.meta.url));

const listTs = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "tests" ? [] : listTs(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });

const OLD = Object.keys(RENAMED_PERMISSIONS).filter((name) => name !== "admin");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
const OLD_LITERAL = new RegExp(`["'\`](${OLD.map(escape).join("|")})["'\`]`);
// A name built in a template: \`file-service.objects.${op}\`.
const OLD_AREAS = [
  ...new Set(OLD.map((name) => name.slice(0, name.lastIndexOf(".")))),
];
const OLD_TEMPLATE = new RegExp(
  `\`(${OLD_AREAS.map(escape).join("|")})\\.\\$\\{`
);

// An old area as a wildcard or brace list: `tereo.files.*.read` was once
// `file-service.*.read`, `tereo.groups.*` `groups.*`. A bare `file-service.*`
// is left alone: that is core's file event types, not permissions.
const OLD_WILDCARD = new RegExp(
  [
    String.raw`(?<![\w.$:/-])(file-service|audit-logs)\.\*\.(read|write|archive|delete|admin)\b`,
    String.raw`(?<![\w.$:/-])file-service\.((buckets|objects|permissions|shares)\.[*{]|\{)`,
    String.raw`(?<![\w.$:/-])(audit-logs|users|roles|groups|clients|organizations|integrations|branding|settings|services|identity-providers|notifications|webhooks|permissions)\.(\*(?!\*)|\{)`,
  ].join("|")
);

// `"admin"` is also a role name and an org member role, so only the shapes
// that test or grant it as a permission count.
const OLD_SUPERUSER = new RegExp(
  [
    String.raw`[pP]ermissions?\.includes\(\s*"admin"\s*\)`,
    String.raw`hasPermission\([^)]*,\s*"admin"\s*\)`,
    String.raw`permissions:\s*\[\s*"admin"`,
    String.raw`requirePermission\(\s*"admin"`,
  ].join("|")
);

describe("permission names", () => {
  it.each([
    ["the four `file-service.*.read`", true],
    ["`file-service.objects.*`", true],
    ["`file-service.{buckets,objects}.*`", true],
    ["`groups.*` permission", true],
    ["`audit-logs.{read,write}`", true],
    ["`file-service.*` events", false],
    ["`tereo.files.*.read`", false],
    ["`core.service.*`", false],
    ["**Listing clients.**", false],
  ])("finds old wildcard names: %s → %s", (line, found) => {
    expect(OLD_WILDCARD.test(line)).toBe(found);
  });

  // Scope names are stored by clients, consents, refresh tokens and
  // trustedCoreScopes, so renaming permissions must leave them alone.
  it("leaves core's scope names unchanged", () => {
    expect(CORE_SCOPES.map((scope) => scope.name)).toEqual([
      "core:account",
      "core:events",
      "core:organizations",
      "core:admin",
      "core:admin.read",
      "core:files",
      "core:files.read",
      "core:audit",
      "core:audit.read",
      "core:webhooks",
      "core:webhooks.read",
    ]);
  });

  it("no source file names a permission by its old name", () => {
    const hits: string[] = [];
    for (const file of listTs(SRC)) {
      const rel = path.relative(SRC, file);
      if (rel === path.join("definitions", "renamedPermissions.ts")) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (
            OLD_LITERAL.test(line) ||
            OLD_TEMPLATE.test(line) ||
            OLD_WILDCARD.test(line) ||
            OLD_SUPERUSER.test(line)
          ) {
            hits.push(`${rel}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });

  it("no doc, spec or ui file names a permission by its old name", () => {
    const repo = path.resolve(SRC, "../../..");
    const roots = [
      "README.md",
      "packages/tereo/docs",
      "packages/tereo/openapi",
      "packages/tereo-ui/src",
      "packages/tereo-sdk/README.md",
      "packages/tereo-sdk/docs",
      "packages/tereo-sdk/src",
      "packages/tereo-react/src",
      "packages/tereo-mcp/src",
    ];
    // Old names kept on purpose: the SDK's and react's checks also serve
    // cores from before the rename, and their tests say so.
    const allowed = new Set([
      "packages/tereo/openapi/bundled-openapi.yaml",
      // Its "Renamed permissions" section lists every old name.
      "packages/tereo/docs/registry.md",
      "packages/tereo-sdk/src/tests/permissions.test.ts",
      "packages/tereo-react/src/tests/permissions.test.ts",
    ]);
    // `webhooks.emit` and `notifications.send` are also SDK methods.
    const names = OLD.filter(
      (name) => name !== "webhooks.emit" && name !== "notifications.send"
    );
    const token = new RegExp(
      // Not after `:`: `core:webhooks.read` is a scope, not a permission.
      `(?<![\\w.$:-])(${names.map(escape).join("|")})(?![\\w-]|\\.\\w)`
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
          if (token.test(line) || OLD_WILDCARD.test(line))
            hits.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
