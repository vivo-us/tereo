// @module-tag unit
// @module-tag platform
/**
 * The rules of `npm run contracts:check`, over inline inputs: which major the
 * core ships as, what may not change from the last release, and when a break
 * is allowed. The real comparison runs in CI against the newest tag.
 */
import type { Contracts } from "../support/pure/contractGate.js";
import { describe, expect, it } from "vitest";
import {
  compareEnv,
  keyPaths,
  removedNames,
} from "../support/pure/contractLists.js";
import {
  checkMajorDirs,
  compareContracts,
  gate,
  latestTag,
  majorOf,
  nextMajor,
  parsePlan,
  pendingMajorPlan,
} from "../support/pure/contractGate.js";

const plan = (bumps: Record<string, string>, name = "p.md") => ({
  name,
  bumps,
});

describe("the base tag", () => {
  it("takes a release over its prereleases, and the highest prerelease", () => {
    expect(
      latestTag([
        "tereo@1.0.0-rc.1",
        "tereo@1.0.0",
        "tereo@0.10.0",
        "tereo@1.0.0-rc.10",
      ])
    ).toBe("tereo@1.0.0");
    expect(
      latestTag(["tereo@1.0.0-rc.2", "tereo@1.0.0-rc.10", "tereo@0.10.0"])
    ).toBe("tereo@1.0.0-rc.10");
    expect(latestTag(["tereo@0.9.3", "tereo@0.10.0"])).toBe("tereo@0.10.0");
    expect(latestTag([])).toBeUndefined();
  });
});

describe("next major", () => {
  it.each([
    ["0.10.0", [plan({ core: "premajor" })], 1],
    ["1.0.0-rc.0", [], 1],
    ["1.0.0-rc.0", [plan({ core: "prerelease" })], 1],
    ["1.0.0-rc.0", [plan({ core: "major" })], 1],
    ["1.0.0-rc.0", [plan({ core: "premajor" })], 2],
    ["1.4.2", [plan({ core: "minor" })], 1],
    ["1.4.2", [plan({ core: "major" })], 2],
    ["1.4.2", [plan({ "@tereo-io/sdk": "major" })], 1],
    ["1.4.2", [plan({ tereo: "major" })], 2],
    ["1.4.2", [plan({ core: "patch" }), plan({ core: "major" })], 2],
  ] as const)("%s with %j ships as v%i", (version, plans, expected) => {
    expect(nextMajor(version, plans)).toBe(expected);
  });

  it("reads the major of a version and refuses other text", () => {
    expect(majorOf("1.0.0-rc.0")).toBe(1);
    expect(() => majorOf("latest")).toThrow("Not a version");
  });

  it("reads a plan's front matter and finds the pending major", () => {
    const parsed = parsePlan(
      "release.md",
      '---\ncore: premajor\n"@tereo-io/sdk": minor\n---\n\nText.\n'
    );
    expect(parsed.bumps).toEqual({
      core: "premajor",
      "@tereo-io/sdk": "minor",
    });
    expect(pendingMajorPlan([parsed])).toBe("release.md");
    expect(pendingMajorPlan([plan({ core: "minor" })])).toBeNull();
    expect(pendingMajorPlan([plan({ "@tereo-io/sdk": "major" })])).toBeNull();
  });
});

const base: Contracts = {
  env: { A: { required: false }, B: { required: true } },
  events: { eventTypes: ["a.b", "c.d"], connectRefusals: ["r1"] },
  cli: { commands: ["migrate", "provision"] },
  helm: { keys: ["api", "api.replicas"] },
};

describe("the compare rules", () => {
  it("fails a removed, newly required or tightened env var", () => {
    const old = base.env;
    expect(compareEnv(old, { ...old })).toEqual([]);
    expect(compareEnv(old, { A: { required: false } })).toEqual([
      "env var removed: B",
    ]);
    expect(compareEnv(old, { ...old, C: { required: true } })).toEqual([
      "new required env var: C",
    ]);
    expect(compareEnv(old, { ...old, A: { required: true } })).toEqual([
      "env var now required: A",
    ]);
    expect(compareEnv(old, { ...old, C: { required: false } })).toEqual([]);
  });

  it("lists Helm key paths, arrays as []", () => {
    expect(
      keyPaths({ api: { replicas: 1, env: [{ name: "x" }] }, tag: "" })
    ).toEqual(["api", "api.replicas", "api.env", "api.env[].name", "tag"]);
    expect(removedNames(["a", "b"], ["a"], "Helm key")).toEqual([
      "Helm key removed: b",
    ]);
  });

  it("passes additions and an unchanged set", () => {
    expect(compareContracts(base, base)).toEqual([]);
    expect(
      compareContracts(base, {
        env: { ...base.env, C: { required: false } },
        events: {
          eventTypes: ["a.b", "c.d", "e.f"],
          connectRefusals: ["r1", "r2"],
        },
        cli: { commands: ["migrate", "provision", "new"] },
        helm: { keys: [...base.helm.keys, "api.new"] },
      })
    ).toEqual([]);
  });

  it("fails each kind of removal", () => {
    expect(
      compareContracts(base, {
        env: { A: { required: false } },
        events: { eventTypes: ["a.b"], connectRefusals: [] },
        cli: { commands: ["migrate"] },
        helm: { keys: ["api"] },
      })
    ).toEqual([
      "env var removed: B",
      "event type removed: c.d",
      "refusal removed: r1",
      "CLI command removed: provision",
      "Helm key removed: api.replicas",
    ]);
  });
});

describe("the gate", () => {
  const breaks = ["env var removed: B"];

  it("fails a break with no major plan", () => {
    expect(gate({ breaks, plan: null, next: 1, baseMajor: 1 })).toEqual({
      errors: breaks,
      warnings: [],
      allowedBy: null,
    });
  });

  it("allows a break when a major plan moves past the base's major", () => {
    expect(gate({ breaks, plan: "x.md", next: 2, baseMajor: 1 })).toEqual({
      errors: [],
      warnings: breaks,
      allowedBy: "x.md",
    });
  });

  it("does not let a plan that ships the base's own major allow a break", () => {
    expect(
      gate({ breaks, plan: "x.md", next: 1, baseMajor: 1 }).errors
    ).toEqual(breaks);
  });
});

describe("the contracts directories", () => {
  const ok = { next: 2, tree: [1, 2], tag: [1], changed: {} };

  it("pass when v<next> exists and older majors match the tag", () => {
    expect(checkMajorDirs(ok)).toEqual([]);
    expect(
      checkMajorDirs({ next: 1, tree: [1], tag: [], changed: {} })
    ).toEqual([]);
  });

  it("fail when v<next> is missing", () => {
    expect(checkMajorDirs({ ...ok, tree: [1] })[0]).toContain(
      "contracts/v2/ is missing"
    );
  });

  it("fail when an older major changed or was deleted", () => {
    expect(checkMajorDirs({ ...ok, changed: { 1: ["env.json"] } })).toEqual([
      "contracts/v1/env.json changed: an older major is immutable",
    ]);
    expect(checkMajorDirs({ ...ok, tree: [2] })[0]).toContain("was deleted");
  });

  it("fail on a stale directory ahead of the next major", () => {
    expect(checkMajorDirs({ ...ok, tree: [1, 2, 3] })[0]).toContain(
      "contracts/v3/ is ahead"
    );
  });

  it("fail on an older major the tag does not have", () => {
    expect(checkMajorDirs({ ...ok, tree: [0, 1, 2] })[0]).toContain(
      "contracts/v0/ is not at the base tag"
    );
  });
});
