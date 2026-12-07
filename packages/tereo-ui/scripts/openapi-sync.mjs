// Copies core's bundled OpenAPI spec into public/ for the API docs page, as
// tereo.yaml (the download) and tereo.json (what Redoc loads: it parses JSON
// natively, far faster than YAML). A missing source only warns, so the UI
// still builds without it. `--source` and `--out-dir` override the paths.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import path from "node:path";

const uiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { values } = parseArgs({
  options: { source: { type: "string" }, "out-dir": { type: "string" } },
});
const source = values.source
  ? path.resolve(values.source)
  : path.resolve(uiRoot, "../tereo/openapi/bundled-openapi.yaml");
const outDir = values["out-dir"]
  ? path.resolve(values["out-dir"])
  : path.join(uiRoot, "public/openapi");

if (existsSync(source)) {
  mkdirSync(outDir, { recursive: true });
  copyFileSync(source, path.join(outDir, "tereo.yaml"));
  writeFileSync(
    path.join(outDir, "tereo.json"),
    JSON.stringify(parse(readFileSync(source, "utf8")))
  );
  console.log(
    `openapi:sync: wrote tereo.yaml and tereo.json from ${path.relative(uiRoot, source)} to ${path.relative(uiRoot, outDir)}`
  );
} else {
  console.warn(
    `openapi:sync: warning: ${path.relative(uiRoot, source)} not found; the API docs page will have no spec`
  );
}
