// Copies core's bundled OpenAPI spec into public/ for the API docs page, as
// tereo.yaml (the download) and tereo.json (what Redoc loads: it parses JSON
// natively, far faster than YAML). Both get `info.version` set to this
// package's version: tereo-ui and core release together (the `core` group), so
// it is the release the docs describe. A missing source only warns, so the UI
// still builds without it. `--source`, `--out-dir` and `--version` override.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseDocument } from "yaml";
import path from "node:path";

const uiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({
  options: {
    source: { type: "string" },
    "out-dir": { type: "string" },
    version: { type: "string" },
  },
});
const version =
  values.version ??
  JSON.parse(readFileSync(path.join(uiRoot, "package.json"), "utf8")).version;
const source = values.source
  ? path.resolve(values.source)
  : path.resolve(uiRoot, "../tereo/openapi/bundled-openapi.yaml");
const outDir = values["out-dir"]
  ? path.resolve(values["out-dir"])
  : path.join(uiRoot, "public/openapi");

if (existsSync(source)) {
  const spec = parseDocument(readFileSync(source, "utf8"));
  spec.setIn(["info", "version"], version);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    path.join(outDir, "tereo.yaml"),
    spec.toString({ lineWidth: 0 })
  );
  writeFileSync(path.join(outDir, "tereo.json"), JSON.stringify(spec.toJSON()));
  console.log(
    `openapi:sync: wrote tereo.yaml and tereo.json (version ${version}) from ${path.relative(uiRoot, source)} to ${path.relative(uiRoot, outDir)}`
  );
} else {
  console.warn(
    `openapi:sync: warning: ${path.relative(uiRoot, source)} not found; the API docs page will have no spec`
  );
}
