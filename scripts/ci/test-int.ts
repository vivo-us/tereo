// The integration suite in docker/test/run.sh's isolated stacks, one per shard
// (TEST_SHARDS, default 4): builds the runner image, runs every shard at once
// and takes the stacks down again (KEEP_TEST_STACK=1 keeps them).
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

const run = (command: string, args: string[]): boolean =>
  spawnSync(command, args, { cwd: ROOT, stdio: "inherit" }).status === 0;

const ok = run("npx", [
  "nx",
  "run-many",
  "-t",
  "test:docker",
  "--parallel=4",
  "--skip-nx-cache",
]);
if (process.env.KEEP_TEST_STACK !== "1") {
  run("docker/test/run.sh", ["down", "-v", "--remove-orphans"]);
}
process.exitCode = ok ? 0 : 1;
