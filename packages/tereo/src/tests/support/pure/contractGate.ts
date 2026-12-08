/**
 * The rules behind `npm run contracts:check`: which major the core will ship
 * as, what may differ from the last release, and whether a break is allowed.
 * Pure, so the unit tests cover them without git or the network.
 */
import { compareEnv, removedNames } from "./contractLists.js";
import type { EventsContract } from "./contractSnapshots.js";
import type { EnvContract } from "./contractLists.js";
import { parse } from "yaml";

/** A version plan under `.nx/version-plans/`: its file name and its bumps. */
export interface VersionPlan {
  name: string;
  bumps: Record<string, string>;
}

/** The projects of the `core` release group, which versions the image. */
const CORE_KEYS = ["core", "tereo", "tereo-ui"];

const MAJOR_BUMPS = ["major", "premajor"];

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/;

/**
 * Semver precedence of two versions: a prerelease sorts before its release,
 * which git's `--sort=v:refname` does not guarantee.
 */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [VERSION.exec(a), VERSION.exec(b)];
  if (!x || !y) throw new Error(`Not a version: ${x ? b : a}`);
  for (const i of [1, 2, 3]) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d;
  }
  if (!x[4] || !y[4]) return (x[4] ? -1 : 0) - (y[4] ? -1 : 0);
  const [p, q] = [x[4].split("."), y[4].split(".")];
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const [m, n] = [/^\d+$/.test(p[i]), /^\d+$/.test(q[i])];
    if (m && n && p[i] !== q[i]) return Number(p[i]) - Number(q[i]);
    if (m !== n) return m ? -1 : 1;
    if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

/** The newest of `tereo@<version>` tags by semver precedence. */
export function latestTag(tags: readonly string[]): string | undefined {
  return tags
    .filter((t) => VERSION.test(t.replace(/^tereo@/, "")))
    .sort((a, b) =>
      compareVersions(b.replace(/^tereo@/, ""), a.replace(/^tereo@/, ""))
    )[0];
}

/** Parses the front matter of a version plan file. */
export function parsePlan(name: string, text: string): VersionPlan {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const bumps = front ? (parse(front[1]!) as Record<string, string>) : {};
  return { name, bumps: bumps ?? {} };
}

/** The plan that bumps the core by a major, if one is waiting to be released. */
export function pendingMajorPlan(plans: readonly VersionPlan[]): string | null {
  const plan = plans.find((p) =>
    CORE_KEYS.some((key) => MAJOR_BUMPS.includes(p.bumps[key] ?? ""))
  );
  return plan?.name ?? null;
}

/** The major of a `x.y.z[-pre]` version. */
export function majorOf(version: string): number {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`Not a version: ${version}`);
  return Number(match[1]);
}

/**
 * The major the core ships as. A major plan moves it up one, as `semver.inc`
 * does: `major` from `1.0.0-rc.0` finishes 1.0.0, `premajor` starts 2.0.0-rc.0.
 * Any other plan leaves it at the current major.
 */
export function nextMajor(
  version: string,
  plans: readonly VersionPlan[]
): number {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`Not a version: ${version}`);
  const [major, minor, patch, pre] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    match[4],
  ] as const;
  const bumps = plans.flatMap((p) =>
    CORE_KEYS.map((key) => p.bumps[key]).filter(Boolean)
  );
  const prereleaseOfMajor = pre !== undefined && minor === 0 && patch === 0;
  if (bumps.includes("premajor")) return major + 1;
  if (bumps.includes("major")) return prereleaseOfMajor ? major : major + 1;
  return major;
}

/** The four contracts a major records, as they are in `contracts/v<N>/`. */
export interface Contracts {
  env: EnvContract;
  events: EventsContract;
  cli: { commands: string[] };
  helm: { keys: string[] };
}

/** What a later release of the same major may not do to `base`. */
export function compareContracts(
  base: Contracts,
  current: Contracts
): string[] {
  return [
    ...compareEnv(base.env, current.env),
    ...removedNames(
      base.events.eventTypes,
      current.events.eventTypes,
      "event type"
    ),
    ...removedNames(
      base.events.connectRefusals,
      current.events.connectRefusals,
      "refusal"
    ),
    ...removedNames(base.cli.commands, current.cli.commands, "CLI command"),
    ...removedNames(base.helm.keys, current.helm.keys, "Helm key"),
  ];
}

/** Which `contracts/v<N>/` directories exist and how they compare with the tag. */
export interface MajorDirs {
  next: number;
  /** Majors with a directory in the working tree. */
  tree: number[];
  /** Majors with a directory at the base tag. */
  tag: number[];
  /** Per major at the tag: the files that differ from the tag's copy. */
  changed: Record<number, string[]>;
}

const GENERATE = "run `npm run contracts:generate -w tereo`";

/** Older majors are immutable; the next one must exist; none may be ahead. */
export function checkMajorDirs({ next, tree, tag, changed }: MajorDirs) {
  const errors: string[] = [];
  if (!tree.includes(next)) {
    errors.push(`contracts/v${next}/ is missing: ${GENERATE}`);
  }
  for (const k of tree) {
    if (k > next) {
      errors.push(
        `contracts/v${k}/ is ahead of the next major (v${next}): delete it, ` +
          "no major plan is pending for it"
      );
    } else if (k < next && !tag.includes(k)) {
      errors.push(
        `contracts/v${k}/ is not at the base tag: it cannot be added`
      );
    }
  }
  for (const k of tag.filter((m) => m < next)) {
    if (!tree.includes(k)) {
      errors.push(`contracts/v${k}/ exists at the base tag and was deleted`);
    }
    for (const file of changed[k] ?? []) {
      errors.push(
        `contracts/v${k}/${file} changed: an older major is immutable`
      );
    }
  }
  return errors;
}

/** Breaks against the last release, as errors or, with a major plan, warnings. */
export function gate(input: {
  breaks: string[];
  plan: string | null;
  next: number;
  baseMajor: number;
}): { errors: string[]; warnings: string[]; allowedBy: string | null } {
  const allowedBy = input.next > input.baseMajor ? input.plan : null;
  return allowedBy
    ? { errors: [], warnings: input.breaks, allowedBy }
    : { errors: input.breaks, warnings: [], allowedBy: null };
}
