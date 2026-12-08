// Checks the public contracts against the last release
// (`npm run contracts:check`, in CI), failing on a break unless a version plan
// bumps the core by a major. Details in docs/stability.md.
//
//   npm run contracts:check                          against the newest tag
//   npm run contracts:check -- --base tereo@0.10.0   against another tag
//   npm run contracts:check -- --verbose             list every API warning
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { compareWithTag, fileAt, run } from "./oasdiff.js";
import {
  CONTRACT_FILES,
  contractsDir,
  resolveNextMajor,
  writeContracts,
} from "./contracts-lib.js";
import {
  checkMajorDirs,
  compareContracts,
  gate,
  latestTag,
  majorOf,
  type Contracts,
} from "../src/tests/support/pure/contractGate.js";

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const baseArg = args.includes("--base")
  ? args[args.indexOf("--base") + 1]
  : process.env.CONTRACTS_BASE_TAG;

const CONTRACTS = "packages/tereo/contracts";
const errors: string[] = [];
const out = (line: string) => console.log(line);

const git = (...a: string[]) => run("git", a);

const tag =
  baseArg ??
  latestTag(git("tag", "-l", "tereo@*").stdout.split("\n").filter(Boolean));
if (!tag) {
  out("No tereo@* tag to compare with; nothing to check.");
  process.exit(0);
}
if (git("rev-parse", "--verify", "--quiet", tag).status !== 0) {
  console.error(`No tag or revision ${tag}; fetch the tags.`);
  process.exit(2);
}

const { version, next, plan } = resolveNextMajor();
const baseMajor = majorOf(tag.replace(/^tereo@/, ""));
out(
  `base ${tag}; core ${version}; next major v${next}` +
    (plan ? ` (major plan: ${plan})` : " (no major plan)")
);

const majorsIn = (names: string[]) =>
  names
    .map((n) => /^v(\d+)$/.exec(n)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);

const treeMajors = majorsIn(
  readdirSync(contractsDir(), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
);
const tagMajors = majorsIn(
  git("ls-tree", "--name-only", `${tag}:${CONTRACTS}`)
    .stdout.split("\n")
    .filter(Boolean)
);

// 1. The files in the tree are what the code generates.
const generated = mkdtempSync(path.join(tmpdir(), "tereo-contracts-"));
try {
  await writeContracts(generated);
  const stale = CONTRACT_FILES.filter((file) => {
    try {
      return (
        readFileSync(path.join(contractsDir(next), file), "utf8") !==
        readFileSync(path.join(generated, file), "utf8")
      );
    } catch {
      return true;
    }
  });
  if (stale.length) {
    errors.push(
      `contracts/v${next}/ is not current (${stale.join(", ")}): ` +
        "run `npm run contracts:generate -w tereo`"
    );
  }
} finally {
  rmSync(generated, { recursive: true, force: true });
}

// 2. Older majors are byte-identical to the tag's copy.
const changed: Record<number, string[]> = {};
for (const k of tagMajors.filter((m) => m < next)) {
  changed[k] = CONTRACT_FILES.filter((file) => {
    const then = fileAt(tag, `${CONTRACTS}/v${k}/${file}`);
    let now: string | null = null;
    try {
      now = readFileSync(path.join(contractsDir(k), file), "utf8");
    } catch {
      // Missing in the tree: reported as a deleted directory or as changed.
    }
    return then !== null && then !== now;
  });
}
errors.push(
  ...checkMajorDirs({ next, tree: treeMajors, tag: tagMajors, changed }).filter(
    // A missing v<next> is already reported by the generated-files check.
    (e) => !(e.startsWith(`contracts/v${next}/ is missing`) && errors.length)
  )
);

// 3. Breaking changes against the last release.
const breaks: string[] = [];
const latestAtTag = Math.max(...tagMajors, -1);
const readSet = (read: (file: string) => string | null): Contracts | null => {
  const [env, events, cli, helm] = CONTRACT_FILES.map(read);
  return env && events && cli && helm
    ? {
        env: JSON.parse(env),
        events: JSON.parse(events),
        cli: JSON.parse(cli),
        helm: JSON.parse(helm),
      }
    : null;
};
if (latestAtTag < 0) {
  out(`${tag} has no contracts/ directory; skipped env, events, CLI and Helm`);
} else {
  const base = readSet((f) => fileAt(tag, `${CONTRACTS}/v${latestAtTag}/${f}`));
  const current = readSet((f) => {
    try {
      return readFileSync(path.join(contractsDir(next), f), "utf8");
    } catch {
      return null;
    }
  });
  if (base && current) breaks.push(...compareContracts(base, current));
}

const { comparisons, notes } = await compareWithTag(tag);
for (const note of notes) out(note);
for (const c of comparisons) {
  out(
    `${c.title}: ${c.errors.length} breaking, ${c.warnings.length} compatible warnings`
  );
  if (verbose) for (const w of c.warnings) out(`  ${w}`);
  breaks.push(...c.errors.map((e) => `${c.title} ${e}`));
}

const verdict = gate({ breaks, plan, next, baseMajor });
if (verdict.warnings.length) {
  out(
    `\n${verdict.warnings.length} breaking change(s) allowed because ` +
      `${verdict.allowedBy} bumps the core by a major:`
  );
  for (const w of verdict.warnings) out(`  warning: ${w}`);
}
errors.push(...verdict.errors.map((e) => `breaking: ${e}`));

if (errors.length) {
  console.error(`\n${errors.length} problem(s):`);
  for (const e of errors) console.error(`  error: ${e}`);
  if (verdict.errors.length) {
    console.error(
      "\nBreaks need a version plan that bumps `core` by a major " +
        "(`npm run version-plan`); see docs/stability.md."
    );
  }
  process.exit(1);
}
out("\ncontracts: ok");
