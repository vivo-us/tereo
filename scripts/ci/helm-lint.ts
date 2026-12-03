// Lints the chart with every example values file, then runs the chart's render
// tests; the chart's own guards fail rendering on a configuration core would
// refuse.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const CHART = path.resolve(import.meta.dirname, "../../charts/tereo");

let failed = false;
const run = (command: string, args: string[]) => {
  const { status } = spawnSync(command, args, { stdio: "inherit" });
  if (status !== 0) failed = true;
};

for (const file of readdirSync(path.join(CHART, "ci")).sort()) {
  if (!file.endsWith(".yaml")) continue;
  run("helm", ["lint", "--strict", CHART, "-f", path.join(CHART, "ci", file)]);
}
for (const file of readdirSync(path.join(CHART, "tests")).sort()) {
  if (file.endsWith(".sh")) run(path.join(CHART, "tests", file), []);
}
process.exitCode = failed ? 1 : 0;
