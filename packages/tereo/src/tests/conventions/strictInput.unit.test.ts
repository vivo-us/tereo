// @module-tag unit
// @module-tag platform
/**
 * Every routed /v1 handler either validates its query or refuses it
 * (`refuseQuery`), and every handler on a body method either validates its
 * body or refuses it (`refuseBody`). A route cannot ship accepting input it
 * ignores. /oauth and /scim keep their RFCs and are not scanned.
 */
import { existsSync, readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import path from "path";
import {
  parseDefinitions,
  parseRegistrations,
  unparsedExports,
} from "../support/pure/strictInputScan.js";

const V1 = fileURLToPath(new URL("../../routes/v1", import.meta.url));

/** Handlers whose query is verified before or inside them by a helper. */
const QUERY_VALIDATED_ELSEWHERE: Record<string, string> = {
  probeArchiveViaSignedUrl: "verifySignedQuery in resolveSignedArchive",
  downloadArchiveViaSignedUrl: "verifySignedQuery in resolveSignedArchive",
  probeViaSignedUrl: "verifySignedQuery in the signed-URL middleware",
  downloadViaSignedUrl: "verifySignedQuery in the signed-URL middleware",
  uploadViaSignedUrl: "verifySignedQuery in the signed-URL middleware",
  downloadObject: "resolveKeyDownload validates the query",
  getObjectMetadata: "resolveKeyDownload validates the query",
  uploadObject: "authorizeUpload refuses the query before the upload is stored",
  getShareViaToken:
    "deliberately ignores the query: share links are pasted into sites that append fbclid and utm_*",
  probeShareViaToken:
    "deliberately ignores the query: share links are pasted into sites that append fbclid and utm_*",
};

/** Handlers that read the request as a stream or multipart form, not as JSON. */
const BODY_IS_A_STREAM: Record<string, string> = {
  uploadAsset: "multipart image upload",
  uploadPhoto: "multipart image upload",
  authorizeUpload: "authorizes the multipart upload that uploadObject stores",
  uploadObject: "multipart object upload",
  uploadPart: "raw part stream",
  uploadViaSignedUrl: "raw object stream",
};

/**
 * Registered last arguments that are not handlers declared in the router's own
 * controllers or in a file it imports from `routes/v1`: none today.
 */
const NOT_A_SCANNED_HANDLER: Record<string, string> = {};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );
const files = walk(V1).filter((f) => f.endsWith(".ts"));
const controllerFiles = files.filter((f) => f.endsWith("controllers.ts"));

/** The `routes/v1` files a router file imports by relative path. */
const importedFiles = (file: string, source: string): string[] =>
  [...source.matchAll(/from\s+["'](\.[^"']+)["']/g)]
    .map((m) => path.resolve(path.dirname(file), m[1].replace(/\.js$/, ".ts")))
    .filter((f) => f.startsWith(V1) && existsSync(f));

type Handler = {
  where: string;
  name: string;
  source: string;
  methods: Set<string>;
};
const handlers = new Map<string, Handler>();
const problems: string[] = [];
let registrations = 0;

for (const file of controllerFiles) {
  for (const line of unparsedExports(readFileSync(file, "utf8"))) {
    problems.push(`${path.relative(V1, file)}: cannot parse "${line}"`);
  }
}

/** A handler that a router passes in as `ifMatch(read, update)`'s read: a GET-like read. */
const READ_WRAPPERS = /\b(?:ifMatch|withParentEtag)\(\s*(\w+)/g;

const note = (
  routerFile: string,
  candidates: string[],
  name: string,
  method: string
) => {
  for (const candidate of candidates) {
    const def = parseDefinitions(readFileSync(candidate, "utf8")).find(
      (d) => d.name === name
    );
    if (!def) continue;
    const key = `${candidate}:${name}`;
    const entry = handlers.get(key) ?? {
      where: `${path.relative(V1, candidate)}:${name}`,
      name,
      source: def.chunk,
      methods: new Set<string>(),
    };
    entry.methods.add(method);
    handlers.set(key, entry);
    return true;
  }
  return false;
};

for (const file of files.filter((f) => !f.endsWith("controllers.ts"))) {
  const source = readFileSync(file, "utf8");
  const candidates = [
    path.join(path.dirname(file), "controllers.ts"),
    file,
    ...importedFiles(file, source),
  ].filter((f) => existsSync(f));
  const where = path.relative(V1, file);
  for (const reg of parseRegistrations(source)) {
    registrations++;
    if (reg.handler === null) {
      problems.push(`${where}: cannot read the handler of ${reg.raw}`);
    } else if (
      !note(file, candidates, reg.handler, reg.method) &&
      !(reg.handler in NOT_A_SCANNED_HANDLER)
    ) {
      problems.push(
        `${where}: handler ${reg.handler} is not declared in a scanned file`
      );
    }
  }
  for (const m of source.matchAll(READ_WRAPPERS)) {
    // An unresolved read (say, a middleware factory) is not a handler.
    note(file, candidates, m[1], "get");
  }
}

const all = [...handlers.values()];

describe("strict input on /v1", () => {
  it("finds the handlers", () => {
    expect(registrations).toBeGreaterThan(240);
    expect(all.length).toBeGreaterThan(200);
  });

  it("resolves every route registration to a scanned handler", () => {
    expect(problems).toEqual([]);
  });

  it("every handler validates or refuses its query", () => {
    const missing = all
      .filter(
        (h) =>
          !/validateQuery\(|refuseQuery\(/.test(h.source) &&
          !(h.name in QUERY_VALIDATED_ELSEWHERE)
      )
      .map((h) => h.where);
    expect(missing).toEqual([]);
  });

  it("every body-method handler validates or refuses its body", () => {
    const missing = all
      .filter((h) => !h.methods.has("get") && !h.methods.has("head"))
      .filter(
        (h) =>
          !/validateBody\(|refuseBody\(/.test(h.source) &&
          !(h.name in BODY_IS_A_STREAM)
      )
      .map((h) => h.where);
    expect(missing).toEqual([]);
  });
});
