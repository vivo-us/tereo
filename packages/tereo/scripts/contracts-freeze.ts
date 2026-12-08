// Writes every frozen contract snapshot (`npm run contracts:freeze -w tereo`),
// the one deliberate way to change them. A snapshot moves only when the
// contract is meant to: the compare tests name this script in their failures.
import { copyFileSync, mkdirSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

/** One snapshot: how to write it, and where it ends up. */
interface Writer {
  name: string;
  write: () => string;
}

/** A byte copy: the snapshot is exactly what the build produced. */
const copy = (from: string, to: string) => {
  mkdirSync(path.dirname(root(to)), { recursive: true });
  copyFileSync(root(from), root(to));
  return to;
};

const WRITERS: Writer[] = [
  {
    name: "OpenAPI",
    write: () => copy("openapi/bundled-openapi.yaml", "openapi/frozen/v1.yaml"),
  },
];

for (const writer of WRITERS) {
  console.log(`${writer.name}: wrote ${writer.write()}`);
}
