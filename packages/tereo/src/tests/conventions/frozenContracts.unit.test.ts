// @module-tag unit
// @module-tag platform
/**
 * The env vars, event types, CLI commands, Helm values and provisioning
 * document are frozen with the /v1 API (rule A): each may grow but not lose
 * or tighten what `contracts/v1/` records. The compares are proven over small
 * inline pairs, then run on the real snapshots.
 */
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import {
  currentCli,
  currentEnv,
  currentEvents,
  currentHelmValues,
  currentProvisioningSchema,
} from "../support/pure/contractSnapshots.js";
import {
  compareSchemas,
  resolverFor,
  type Schema,
} from "../support/pure/contractCompare.js";
import {
  compareEnv,
  keyPaths,
  removedNames,
} from "../support/pure/contractLists.js";

const frozen = (name: string) =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../../contracts/v1/${name}`, import.meta.url)),
      "utf8"
    )
  );

const message = (what: string) =>
  `The ${what} contract is frozen (rule A): additions are allowed, removals ` +
  "and tightening are not. If this change is deliberate, update the " +
  "snapshot with `npm run contracts:freeze -w tereo`.";

describe("rule A over inline contracts", () => {
  it("fails a removed, newly required or tightened env var", () => {
    const old = { A: { required: false }, B: { required: true } };
    expect(
      compareEnv(old, { A: { required: false }, B: { required: true } })
    ).toEqual([]);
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

  it("fails a removed event type, CLI command or Helm key", () => {
    expect(removedNames(["a.b", "c.d"], ["a.b", "e.f"], "event type")).toEqual([
      "event type removed: c.d",
    ]);
    expect(removedNames(["a"], ["a", "b"], "CLI command")).toEqual([]);
    const keys = keyPaths({
      api: { replicas: 1, env: [{ name: "x" }] },
      tag: "",
    });
    expect(keys).toEqual([
      "api",
      "api.replicas",
      "api.env",
      "api.env[].name",
      "tag",
    ]);
    expect(
      removedNames(keys, keyPaths({ api: { replicas: 1 } }), "Helm key")
    ).toEqual([
      "Helm key removed: api.env",
      "Helm key removed: api.env[].name",
      "Helm key removed: tag",
    ]);
  });

  it("fails a provisioning schema that loses or tightens a property", () => {
    const ctx = {
      direction: "request" as const,
      path: "provisioning",
      resolveFrozen: (n: unknown) => n as Schema,
      resolveCurrent: (n: unknown) => n as Schema,
    };
    const doc = (props: Schema, required: string[] = []): Schema => ({
      type: "object",
      properties: props,
      required,
    });
    const str = { type: "string" };
    const old = doc({ version: str, service: str });
    expect(
      compareSchemas(old, doc({ version: str, service: str, x: str }), ctx)
    ).toEqual([]);
    expect(compareSchemas(old, doc({ version: str }), ctx).join()).toContain(
      "service: property removed"
    );
    expect(
      compareSchemas(
        old,
        doc({ version: str, service: str }, ["service"]),
        ctx
      ).join()
    ).toContain("service: now required");
  });
});

describe("the frozen contracts", () => {
  it("still hold for env vars", () => {
    expect(
      compareEnv(frozen("env.json"), currentEnv()),
      message("env")
    ).toEqual([]);
  });

  it("still hold for event types and socket refusals", () => {
    const old = frozen("events.json");
    const now = currentEvents();
    expect(
      [
        ...removedNames(old.eventTypes, now.eventTypes, "event type"),
        ...removedNames(old.connectRefusals, now.connectRefusals, "refusal"),
      ],
      message("event type")
    ).toEqual([]);
  });

  it("still hold for CLI commands", () => {
    expect(
      removedNames(
        frozen("cli.json").commands,
        currentCli().commands,
        "CLI command"
      ),
      message("CLI")
    ).toEqual([]);
  });

  it("still hold for Helm values keys", () => {
    expect(
      removedNames(
        frozen("helm-values.json").keys,
        currentHelmValues().keys,
        "Helm key"
      ),
      message("Helm values")
    ).toEqual([]);
  });

  it("still hold for the provisioning document schema", () => {
    const old = frozen("provisioning.schema.json") as Schema;
    const now = currentProvisioningSchema() as Schema;
    expect(
      compareSchemas(old, now, {
        direction: "request",
        path: "provisioning",
        resolveFrozen: resolverFor(old),
        resolveCurrent: resolverFor(now),
      }),
      message("provisioning")
    ).toEqual([]);
  });
});
