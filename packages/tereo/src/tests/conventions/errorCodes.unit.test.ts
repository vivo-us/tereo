// @module-tag unit
// @module-tag platform
import { CONNECT_REFUSALS } from "@tereo-io/sdk/realtime";
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import ts from "typescript";
import path from "path";

// Every error code core's own API can answer with is in docs/errors.md's
// `## Codes` table, under the status it answers with. Codes and statuses are
// read from the source: each AppError construction resolved through its
// class's constructor down to AppError, the helpers that take a code and throw
// with it, and the codes errors.ts maps library errors to.
//
// The OAuth/OIDC and SCIM endpoints follow their RFCs' codes (RFC 6749 §5.2,
// RFC 6750 §3.1, OIDC Core §3.1.2.6, RFC 7644 §3.12): those constructions are
// listed under `## Protocol codes` instead, and are not held to this API's
// snake_case rule.
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const ERRORS_FILE = path.join(SRC, "utils/errors.ts");
const DOCS = fileURLToPath(new URL("../../../docs/", import.meta.url));
const CODE = /^[a-z][a-z0-9]*(_[a-z0-9]+)+$|^[a-z]+$/;

// Source folders whose errors answer protocol endpoints only.
const PROTOCOL_DIRS = /^(routes\/(oauth|well-known|scim)|utils\/scim)\//;
// Error classes that only protocol code throws.
const PROTOCOL_CLASSES = new Set(["OAuth2Error", "InvalidGrantError"]);

interface Pair {
  status: number | undefined;
  code: string;
  at: string;
  protocol: boolean;
}

const parse = (file: string) =>
  ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );

const walk = (node: ts.Node, visit: (n: ts.Node) => void): void => {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
};

const relative = (n: ts.Node) => path.relative(SRC, n.getSourceFile().fileName);

const where = (n: ts.Node) => {
  const file = n.getSourceFile();
  const { line } = file.getLineAndCharacterOfPosition(n.getStart());
  return `${relative(n)}:${line + 1}`;
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(path.join(SRC, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
    .map((f) => path.join(SRC, dir, f));

const apiSourceFiles = (): string[] =>
  sourceFiles(".").filter(
    (f) => !/^(tests|websocket|scripts|cli)\//.test(path.relative(SRC, f))
  );

const errorsFile = parse(ERRORS_FILE);

const errorClasses = new Map<string, ts.ClassDeclaration>();
walk(errorsFile, (n) => {
  if (ts.isClassDeclaration(n) && n.name) errorClasses.set(n.name.text, n);
});

/** What a construction comes to: a status if it is a literal, and the code expression. */
interface Resolved {
  status: number | undefined;
  code: ts.Expression | undefined;
}

const numberOf = (e: ts.Expression | undefined) =>
  e && ts.isNumericLiteral(e) ? Number(e.text) : undefined;

/** Follows `new <cls>(args)` through each constructor's `super(...)` to AppError's (status, code). */
const resolveConstruction = (
  cls: string,
  args: readonly (ts.Expression | undefined)[]
): Resolved => {
  if (cls === "AppError") return { status: numberOf(args[0]), code: args[1] };
  const decl = errorClasses.get(cls)!;
  const parent = decl.heritageClauses?.[0]?.types[0]?.expression.getText();
  const ctor = decl.members.find(ts.isConstructorDeclaration);
  if (!ctor) return resolveConstruction(parent!, args);

  const bound = new Map<string, ts.Expression | undefined>();
  ctor.parameters.forEach((p, i) =>
    bound.set(p.name.getText(), args[i] ?? p.initializer)
  );
  let superArgs: (ts.Expression | undefined)[] = [];
  walk(ctor, (n) => {
    if (
      ts.isCallExpression(n) &&
      n.expression.kind === ts.SyntaxKind.SuperKeyword
    ) {
      superArgs = n.arguments.map((a) =>
        ts.isIdentifier(a) && bound.has(a.text) ? bound.get(a.text) : a
      );
    }
  });
  return resolveConstruction(parent!, superArgs);
};

/** The name and parameters of the function `n` is in. */
const enclosingFunction = (
  n: ts.Node
): { name: string; params: string[] } | null => {
  for (let p = n.parent; p; p = p.parent) {
    if (
      ts.isFunctionDeclaration(p) ||
      ts.isArrowFunction(p) ||
      ts.isFunctionExpression(p)
    ) {
      const name =
        p.name?.getText() ??
        (ts.isVariableDeclaration(p.parent) ? p.parent.name.getText() : null);
      if (!name) return null;
      return { name, params: p.parameters.map((q) => q.name.getText()) };
    }
  }
  return null;
};

/** A function that throws an AppError with the code it is given: its name, the code's index and the status. */
interface Helper {
  name: string;
  index: number;
  status: number | undefined;
  protocol: boolean;
}

const restPairs = (): Pair[] => {
  const pairs: Pair[] = [];
  const helpers: Helper[] = [];
  const files = apiSourceFiles().map(parse);
  for (const file of files) {
    walk(file, (n) => {
      if (
        !ts.isNewExpression(n) ||
        !ts.isIdentifier(n.expression) ||
        !errorClasses.has(n.expression.text)
      ) {
        return;
      }
      const cls = n.expression.text;
      const protocol =
        PROTOCOL_CLASSES.has(cls) || PROTOCOL_DIRS.test(relative(n));
      const { status, code } = resolveConstruction(cls, n.arguments ?? []);
      if (code && ts.isStringLiteral(code)) {
        pairs.push({ status, code: code.text, at: where(n), protocol });
      } else if (code && ts.isIdentifier(code)) {
        const fn = enclosingFunction(n);
        const index = fn?.params.indexOf(code.text) ?? -1;
        if (fn && index >= 0) {
          helpers.push({ name: fn.name, index, status, protocol });
        }
      }
    });
  }
  for (const file of files) {
    walk(file, (n) => {
      if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) return;
      const callee = n.expression.text;
      for (const helper of helpers.filter((h) => h.name === callee)) {
        const arg = n.arguments[helper.index];
        if (arg && ts.isStringLiteral(arg)) {
          pairs.push({
            status: helper.status,
            code: arg.text,
            at: where(n),
            protocol: helper.protocol || PROTOCOL_DIRS.test(relative(n)),
          });
        }
      }
    });
  }

  // The codes `errorResponse` maps library and database errors to.
  walk(errorsFile, (n) => {
    if (!ts.isObjectLiteralExpression(n)) return;
    const prop = (name: string) =>
      n.properties.find(
        (p): p is ts.PropertyAssignment =>
          ts.isPropertyAssignment(p) && p.name.getText() === name
      )?.initializer;
    const code = prop("code");
    const status = numberOf(prop("status"));
    // A body-parser error keeps the 4xx status the parser gave it (400, 415).
    if (code && ts.isStringLiteral(code) && status !== undefined) {
      pairs.push({
        status,
        code: code.text,
        at: where(n),
        protocol: false,
      });
    }
  });
  return pairs;
};

/** A docs/errors.md section's table: each code and the statuses it is listed under. */
const documentedStatuses = (heading: string): Map<string, Set<number>> => {
  const doc = readFileSync(path.join(DOCS, "errors.md"), "utf8");
  const start = doc.indexOf(`\n${heading}\n`);
  if (start === -1) return new Map();
  const from = doc.slice(start + 1);
  const end = from.indexOf("\n## ", 1);
  const section = end === -1 ? from : from.slice(0, end);
  const documented = new Map<string, Set<number>>();
  for (const [, status, codes] of section.matchAll(
    /^\|\s*(\d{3})\s*\|(.*)\|$/gm
  )) {
    for (const [, code] of codes.matchAll(/`([A-Za-z_]+)`/g)) {
      if (!documented.has(code)) documented.set(code, new Set());
      documented.get(code)!.add(Number(status));
    }
  }
  return documented;
};

const describePair = ({ status, code, at }: Pair) =>
  `${status ?? "?"} ${code} (${at})`;

describe("error codes", () => {
  const pairs = restPairs();
  const api = pairs.filter((p) => !p.protocol);
  const protocol = pairs.filter((p) => p.protocol);

  it("finds the codes it should", () => {
    const codes = api.map((p) => p.code);
    for (const code of [
      "invalid_request",
      "invalid_cursor",
      "invalid_token",
      "unauthorized",
      "forbidden",
      "not_found",
      "conflict",
      "resource_archived",
      "managed_by_provisioning",
      "payload_too_large",
      "uri_too_long",
      "too_many_requests",
      "temporarily_unavailable",
      "server_error",
    ]) {
      expect(codes).toContain(code);
    }
    expect(protocol.map((p) => p.code)).toContain("invalid_grant");
  });

  it("names every code of core's own API in snake_case", () => {
    expect(api.filter((p) => !CODE.test(p.code)).map(describePair)).toEqual([]);
  });

  it("resolves a status for every code", () => {
    expect(
      pairs.filter((p) => p.status === undefined).map(describePair)
    ).toEqual([]);
  });

  it("lists every code core's own API answers with in docs/errors.md, under its status", () => {
    const documented = documentedStatuses("## Codes");
    const wrong = api.filter(
      (p) => p.status !== undefined && !documented.get(p.code)?.has(p.status)
    );
    expect(wrong.map(describePair)).toEqual([]);
  });

  it("lists in docs/errors.md only codes core's own API answers with, under their status", () => {
    const thrown = new Set(api.map((p) => `${p.status} ${p.code}`));
    const stale = [...documentedStatuses("## Codes")].flatMap(
      ([code, statuses]) =>
        [...statuses]
          .filter((status) => !thrown.has(`${status} ${code}`))
          .map((status) => `${status} ${code}`)
    );
    expect(stale).toEqual([]);
  });

  it("lists every protocol endpoint's code under Protocol codes", () => {
    const documented = documentedStatuses("## Protocol codes");
    const wrong = protocol.filter(
      (p) => p.status !== undefined && !documented.get(p.code)?.has(p.status)
    );
    expect(wrong.map(describePair)).toEqual([]);
  });

  it("lists every socket code in docs/realtime.md", () => {
    const doc = readFileSync(path.join(DOCS, "realtime.md"), "utf8");
    const listed = new Set([...doc.matchAll(/`([a-z_]+)`/g)].map((m) => m[1]));
    expect(CONNECT_REFUSALS.filter((code) => !listed.has(code))).toEqual([]);
  });
});
