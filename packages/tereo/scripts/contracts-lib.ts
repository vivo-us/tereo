import "./openapi-env.js";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "fs";
import { fileURLToPath } from "url";
import path from "path";
import {
  nextMajor,
  parsePlan,
  pendingMajorPlan,
} from "../src/tests/support/pure/contractGate.js";

const here = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const repo = (p: string) =>
  fileURLToPath(new URL(`../../../${p}`, import.meta.url));

/** The four generated files of a major, by name. */
export const CONTRACT_FILES = [
  "env.json",
  "events.json",
  "cli.json",
  "helm-values.json",
] as const;

export const contractsDir = (major?: number) =>
  here(major === undefined ? "contracts" : `contracts/v${major}`);

/**
 * The unreleased version plans, read from the working tree. None once a
 * release consumes the last one, when git drops the empty directory.
 */
export const readPlans = () => {
  const dir = repo(".nx/version-plans");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => parsePlan(f, readFileSync(path.join(dir, f), "utf8")));
};

/** The major the core ships as, and the plan that makes it one, if any. */
export const resolveNextMajor = () => {
  const version = JSON.parse(
    readFileSync(here("package.json"), "utf8")
  ).version;
  const plans = readPlans();
  return {
    version: version as string,
    next: nextMajor(version, plans),
    plan: pendingMajorPlan(plans),
  };
};

/** Writes the current contracts into `dir`, one trailing newline per file. */
export const writeContracts = async (dir: string) => {
  // Loaded after the env is set: the builders read modules that parse it.
  const state = await import("../src/tests/support/pure/contractSnapshots.js");
  const files = {
    "env.json": state.currentEnv(),
    "events.json": state.currentEvents(),
    "cli.json": state.currentCli(),
    "helm-values.json": state.currentHelmValues(),
  };
  mkdirSync(dir, { recursive: true });
  for (const [name, value] of Object.entries(files)) {
    writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);
  }
};
