// Writes every frozen contract snapshot (`npm run contracts:freeze -w tereo`),
// the one deliberate way to change them. A snapshot moves only when the
// contract is meant to: the compare tests name this script in their failures.
import "./openapi-env.js";
import { mkdirSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

/** One snapshot: how to write it, and where it ends up. */
interface Writer {
  name: string;
  write: () => string;
}

/** A JSON snapshot of the current state, one trailing newline. */
const json = (to: string, value: unknown) => {
  mkdirSync(path.dirname(root(to)), { recursive: true });
  writeFileSync(root(to), `${JSON.stringify(value, null, 2)}\n`);
  return to;
};

// Loaded after the env is set: the snapshots read modules that parse it.
const snapshots =
  await import("../src/tests/support/pure/contractSnapshots.js");

const WRITERS: Writer[] = [
  {
    name: "env vars",
    write: () => json("contracts/v1/env.json", snapshots.currentEnv()),
  },
  {
    name: "event types",
    write: () => json("contracts/v1/events.json", snapshots.currentEvents()),
  },
  {
    name: "CLI commands",
    write: () => json("contracts/v1/cli.json", snapshots.currentCli()),
  },
  {
    name: "Helm values",
    write: () =>
      json("contracts/v1/helm-values.json", snapshots.currentHelmValues()),
  },
];

for (const writer of WRITERS) {
  console.log(`${writer.name}: wrote ${writer.write()}`);
}
