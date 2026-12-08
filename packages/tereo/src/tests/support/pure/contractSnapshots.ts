/**
 * The current state of each public contract, in the shape of its file under
 * `contracts/v<N>/`. `scripts/contracts-generate.ts` writes these and
 * `scripts/contracts-check.ts` compares them with what is committed.
 */
import { CONNECT_REFUSALS } from "@tereo-io/sdk/realtime";
import { COMMAND_NAMES } from "../../../cli/commands.js";
import type { EnvContract } from "./contractLists.js";
import { keyPaths } from "./contractLists.js";
import { EnvShape } from "../../../env.js";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import { parse } from "yaml";
import {
  EVENT_TYPES,
  TEST_EVENT_TYPE,
} from "../../../definitions/eventTypes.js";

const sorted = (names: Iterable<string>) => [...new Set(names)].sort();

export const currentEnv = (): EnvContract =>
  Object.fromEntries(
    Object.entries(EnvShape.shape)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, field]) => [name, { required: !field.isOptional() }])
  );

export interface EventsContract {
  eventTypes: string[];
  connectRefusals: string[];
}

export const currentEvents = (): EventsContract => ({
  eventTypes: sorted([...EVENT_TYPES.map((e) => e.eventType), TEST_EVENT_TYPE]),
  connectRefusals: sorted(CONNECT_REFUSALS),
});

export const currentCli = () => ({ commands: sorted(COMMAND_NAMES) });

export const currentHelmValues = () => {
  const file = fileURLToPath(
    new URL("../../../../../../charts/tereo/values.yaml", import.meta.url)
  );
  return { keys: sorted(keyPaths(parse(readFileSync(file, "utf8")))) };
};
