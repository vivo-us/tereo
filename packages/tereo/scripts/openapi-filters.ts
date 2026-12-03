// Writes each list's filter parameters into the OpenAPI path files, from the
// filters its `createCursorQuerySchema` declares (`npm run openapi:filters`,
// then `npm run openapi:build`). Parameters it writes carry
// `x-generated: filters` and are rewritten at every run; a hand-written
// `filter[...]` parameter on a list is kept and not generated again.
import "./openapi-env.js";
import {
  declaredLists,
  filterParams,
} from "../src/tests/support/pure/filterParams.js";
import { readFileSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import {
  isMap,
  isSeq,
  parse,
  parseDocument,
  type Document,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";

const OPENAPI = fileURLToPath(new URL("../openapi", import.meta.url));

// Filters that were plain query parameters before they were `filter[...]`.
const RENAMED = new Set([
  "organizationId",
  "definitionSource",
  "q",
  "search",
  "channel",
]);
const RENAMED_ON = new Set([
  "/v1/admin/groups",
  "/v1/account/organizations",
  "/v1/admin/notifications/connections",
]);

// The placeholders the spec carried before the filters were generated.
const PLACEHOLDER = /^filter\[field(_op)?\]$/;

const root = parse(
  readFileSync(path.join(OPENAPI, "openapi.yaml"), "utf8")
) as {
  paths: Record<string, { $ref: string }>;
};
const bundled = parse(
  readFileSync(path.join(OPENAPI, "bundled-openapi.yaml"), "utf8")
) as { paths: Record<string, { get?: unknown }> };
const getPaths = Object.keys(bundled.paths).filter((p) => bundled.paths[p].get);

const resolveName = (
  item: unknown,
  file: string,
  doc: Document
): string | undefined => {
  if (!isMap(item)) return undefined;
  const ref = item.get("$ref");
  if (typeof ref === "string") {
    const [target, pointer] = ref.split("#");
    const source = target
      ? parseDocument(
          readFileSync(path.resolve(path.dirname(file), target), "utf8")
        )
      : doc;
    const node = source.getIn(pointer.split("/").slice(1)) as
      YAMLMap | undefined;
    return node?.get("name") as string | undefined;
  }
  return item.get("name") as string | undefined;
};

const edited = new Map<string, Document>();
const docOf = (file: string): Document => {
  let doc = edited.get(file);
  if (!doc) {
    doc = parseDocument(readFileSync(file, "utf8"));
    edited.set(file, doc);
  }
  return doc;
};

const lists = await declaredLists(getPaths);
for (const list of lists) {
  if (!list.path) {
    console.error(`No OpenAPI list for ${list.file} ${list.exportName}`);
    process.exitCode = 1;
    continue;
  }
  const ref = root.paths[list.path]?.$ref;
  if (!ref) throw new Error(`${list.path} is not in openapi.yaml`);
  const [relFile, pointer] = ref.split("#");
  const file = path.join(OPENAPI, relFile);
  const doc = docOf(file);
  const op = doc.getIn([
    ...pointer
      .split("/")
      .slice(1)
      .map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~")),
    "get",
  ]) as YAMLMap;
  const params = op.get("parameters") as YAMLSeq;
  if (!isSeq(params)) throw new Error(`${list.path} has no parameters`);

  const kept = new Set<string>();
  let at = -1;
  const remove: number[] = [];
  params.items.forEach((item, i) => {
    const name = resolveName(item, file, doc);
    const placeholder = name !== undefined && PLACEHOLDER.test(name);
    const generated = isMap(item) && item.get("x-generated") === "filters";
    const renamed =
      RENAMED_ON.has(list.path!) && name !== undefined && RENAMED.has(name);
    if (placeholder || generated || renamed) {
      remove.push(i);
      if (at < 0) at = i;
    } else if (name?.startsWith("filter[")) {
      kept.add(name);
    }
  });
  const fresh = filterParams(list.filters)
    .filter((p) => !kept.has(p.name))
    .map((p) =>
      doc.createNode({
        name: p.name,
        in: "query",
        required: false,
        description: p.description,
        schema: p.schema,
        "x-generated": "filters",
      })
    );
  const insertAt = at >= 0 ? at : params.items.length;
  params.items = [
    ...params.items.slice(0, insertAt).filter((_, i) => !remove.includes(i)),
    ...fresh,
    ...params.items
      .slice(insertAt)
      .filter((_, i) => !remove.includes(i + insertAt)),
  ];
}

for (const [file, doc] of edited) {
  writeFileSync(file, doc.toString({ lineWidth: 0 }));
}
console.log(`Updated ${edited.size} path files`);
