/**
 * Rule A for the contracts that are lists of names: an env var, event type,
 * CLI command or Helm key may be added but never removed, and an env var may
 * not start to be required.
 */

/** Env var name to whether the service refuses to start without it. */
export type EnvContract = Record<string, { required: boolean }>;

/** Names in `frozen` that `current` no longer has. */
export function removedNames(
  frozen: readonly string[],
  current: readonly string[],
  what: string
): string[] {
  const have = new Set(current);
  return frozen.filter((n) => !have.has(n)).map((n) => `${what} removed: ${n}`);
}

export function compareEnv(
  frozen: EnvContract,
  current: EnvContract
): string[] {
  const out: string[] = [];
  for (const [name, { required }] of Object.entries(frozen)) {
    const now = current[name];
    if (!now) out.push(`env var removed: ${name}`);
    else if (now.required && !required) {
      out.push(`env var now required: ${name}`);
    }
  }
  for (const [name, { required }] of Object.entries(current)) {
    if (required && !frozen[name]) out.push(`new required env var: ${name}`);
  }
  return out;
}

/** Every key path of a parsed values file: dotted, array items as `[]`. */
export function keyPaths(node: unknown, prefix = ""): string[] {
  const out: string[] = [];
  const add = (path: string, child: unknown) => {
    out.push(path, ...keyPaths(child, path));
  };
  if (Array.isArray(node)) {
    for (const item of node) out.push(...keyPaths(item, `${prefix}[]`));
  } else if (node && typeof node === "object") {
    for (const [key, child] of Object.entries(node)) {
      add(prefix ? `${prefix}.${key}` : key, child);
    }
  }
  return [...new Set(out)];
}
