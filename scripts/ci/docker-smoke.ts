// Builds the release image (and the migrate image) and starts it with its
// database and Redis (docker-compose.yml): migrate and seed a fresh database,
// then core must answer its health check and serve the UI. Also checks that
// the app image has no Prisma CLI (migrations run from the migrate image).
// Logs on failure; always torn down.
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PORT = process.env.CORE_PORT ?? "4001";
// The tag docker-compose.yml gives the app build.
const APP_IMAGE = "tereo:local";

const compose = (...args: string[]): boolean =>
  spawnSync(
    "docker",
    ["compose", "-f", "docker-compose.yml", "-p", "smoke", ...args],
    { cwd: ROOT, stdio: "inherit" }
  ).status === 0;

const answers = async (urlPath: string, accept?: string): Promise<boolean> => {
  try {
    const res = await fetch(`http://localhost:${PORT}${urlPath}`, {
      headers: accept ? { Accept: accept } : {},
    });
    return res.ok;
  } catch {
    return false;
  }
};

const hasNoPrismaCli = (image: string): boolean =>
  spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--entrypoint",
      "sh",
      image,
      "-c",
      "! test -e node_modules/.bin/prisma && ! test -e /app/node_modules/.bin/prisma",
    ],
    { stdio: "inherit" }
  ).status === 0;

const check = (ok: boolean, failure: string): boolean => {
  if (!ok) console.error(failure);
  return ok;
};

let ok: boolean;
try {
  ok =
    compose("up", "-d", "--build", "--wait", "--wait-timeout", "300", "core") &&
    check(await answers("/health/ready"), "/health/ready did not answer") &&
    check(
      await answers("/setup", "text/html"),
      "The UI's /setup did not answer"
    ) &&
    check(hasNoPrismaCli(APP_IMAGE), "The app image carries the Prisma CLI");
  if (!ok) compose("logs", "--no-color", "migrate", "core");
} finally {
  compose("down", "-v", "--remove-orphans");
}
console.log(ok ? "Smoke test passed" : "Smoke test failed");
process.exitCode = ok ? 0 : 1;
