/** Every operator command and its help line, in help order. Names are part of the frozen 1.0 contract. */
export const COMMANDS = [
  {
    name: "rewrap-master-key",
    help: "Re-wrap every wrapped DEK under the active master key",
  },
  {
    name: "outbox-replay",
    help: "Return dead-lettered outbox rows to the reaper",
  },
  {
    name: "generate-secret",
    help: "Print a new client secret in the tereo_sk_ format",
  },
  {
    name: "provision",
    help: "Apply the provisioning documents [--path <path>] [--dry-run]",
  },
  {
    name: "provisioning-schema",
    help: "Print the JSON Schema provisioning documents validate against",
  },
  {
    name: "adopt-baseline",
    help: "Move a 0.x database onto the 1.0 migration baseline [--dry-run]",
  },
  {
    name: "register-core",
    help: "Register this release's own declaration [--accept-older, after a rollback]",
  },
] as const;

export const COMMAND_NAMES: string[] = COMMANDS.map((c) => c.name);

/** The help line of one command, its description aligned in a column. */
export const helpLine = (c: { name: string; help: string }): string =>
  `  ${c.name.padEnd(19)}  ${c.help}`;
