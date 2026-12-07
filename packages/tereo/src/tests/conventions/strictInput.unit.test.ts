// @module-tag unit
// @module-tag platform
/**
 * Every routed /v1 handler either validates its query or refuses it
 * (`refuseQuery`), and every handler on a body method either validates its
 * body or refuses it (`refuseBody`). A route cannot ship accepting input it
 * ignores. /oauth and /scim keep their RFCs and are not scanned.
 */
import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import path from "path";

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
  getShareViaToken:
    "deliberately ignores the query: share links are pasted into sites that append fbclid and utm_*",
  probeShareViaToken:
    "deliberately ignores the query: share links are pasted into sites that append fbclid and utm_*",
};

/** Handlers that read the request as a stream or multipart form, not as JSON. */
const BODY_IS_A_STREAM: Record<string, string> = {
  getUserIfReadable:
    "reads the user for the PUT's ETag; putReportsTo validates the body",
  uploadAsset: "multipart image upload",
  uploadPhoto: "multipart image upload",
  authorizeUpload: "authorizes the multipart upload that uploadObject stores",
  uploadObject: "multipart object upload",
  uploadPart: "raw part stream",
  uploadViaSignedUrl: "raw object stream",
};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
  );
const files = walk(V1).filter((f) => f.endsWith(".ts"));

const ROUTE =
  /\b(?:\w*[rR]outer)\.(get|post|put|patch|delete|head)\(([\s\S]*?)\);/g;

const methodsByDirAndName = new Map<string, Set<string>>();
const methodsByName = new Map<string, Set<string>>();
const add = (map: Map<string, Set<string>>, key: string, method: string) => {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key)?.add(method);
};
for (const file of files.filter((f) => !f.endsWith("controllers.ts"))) {
  const source = readFileSync(file, "utf8");
  for (const m of source.matchAll(ROUTE)) {
    for (const id of new Set(m[2].match(/\b[a-zA-Z_]\w*\b/g) ?? [])) {
      add(methodsByDirAndName, `${path.dirname(file)}|${id}`, m[1]);
      add(methodsByName, id, m[1]);
    }
  }
}

type Handler = {
  where: string;
  name: string;
  source: string;
  methods: Set<string>;
};

const handlers: Handler[] = [];
for (const file of files.filter((f) => f.endsWith("controllers.ts"))) {
  const chunks = readFileSync(file, "utf8").split(/^(?=export const )/m);
  for (const source of chunks) {
    const m = source.match(
      /^export const (\w+) = (?:async )?\(([\s\S]*?)\) =>/
    );
    if (!m || !/\bRequest\b/.test(m[2])) continue;
    const methods =
      methodsByDirAndName.get(`${path.dirname(file)}|${m[1]}`) ??
      methodsByName.get(m[1]);
    if (!methods) continue; // a helper, not mounted
    handlers.push({
      where: `${path.relative(V1, file)}:${m[1]}`,
      name: m[1],
      source,
      methods,
    });
  }
}

describe("strict input on /v1", () => {
  it("finds the handlers", () => {
    expect(handlers.length).toBeGreaterThan(200);
  });

  it("every handler validates or refuses its query", () => {
    const missing = handlers
      .filter(
        (h) =>
          !/validateQuery\(|refuseQuery\(/.test(h.source) &&
          !(h.name in QUERY_VALIDATED_ELSEWHERE)
      )
      .map((h) => h.where);
    expect(missing).toEqual([]);
  });

  it("every body-method handler validates or refuses its body", () => {
    const missing = handlers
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
