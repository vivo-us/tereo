// The end-to-end suite (packages/tereo-e2e): starts docker-compose.yml's
// Postgres and Redis, whose ports the suite's config defaults to, runs the
// specs in Chromium against a core it starts itself, and takes them down again
// (KEEP_E2E_STACK=1 keeps them). E2E_SCRIPT=e2e:all adds the @slow tests. The
// browser comes from `npm run e2e:browsers`.
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

const run = (command: string, args: string[]): boolean =>
  spawnSync(command, args, { cwd: ROOT, stdio: "inherit" }).status === 0;

const compose = (...args: string[]) =>
  run("docker", ["compose", "-f", "docker-compose.yml", "-p", "e2e", ...args]);

let ok = compose(
  "up",
  "-d",
  "--wait",
  "--wait-timeout",
  "300",
  "postgres",
  "redis"
);
if (ok) ok = run("npm", ["run", process.env.E2E_SCRIPT ?? "e2e"]);
if (process.env.KEEP_E2E_STACK !== "1") {
  compose("down", "-v", "--remove-orphans");
}
process.exitCode = ok ? 0 : 1;
