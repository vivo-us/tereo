/**
 * A source scanner for the strict-input convention test: finds the route
 * registrations in a router file and the declarations in a controllers file.
 * It is textual on purpose (no TypeScript compiler), and it fails closed:
 * what it cannot read comes back as `handler: null` or in `unparsedExports`,
 * which the convention test turns into a failure.
 */

export type Registration = {
  receiver: string;
  /** `get`, `post`, ... or `route`/`all`, which this scanner does not read. */
  method: string;
  /** The last argument as a bare identifier (`controllers.` stripped), else null. */
  handler: string | null;
  raw: string;
};

export type Definition = { name: string; chunk: string };

const METHODS = ["get", "post", "put", "patch", "delete", "head"];

const stripComments = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** The text between the parenthesis at `open` and its match, and the index after it. */
const balanced = (
  source: string,
  open: number
): { inner: string; end: number } | null => {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return { inner: source.slice(open + 1, i), end: i + 1 };
    }
  }
  return null;
};

/** Splits at the commas that are not inside a bracket or a string. */
const topLevelArgs = (inner: string): string[] => {
  const args: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      args.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  args.push(inner.slice(start));
  return args.map((a) => a.trim()).filter((a) => a !== "");
};

/**
 * Every `<receiver>.<method>(...)` that is a route registration: the receiver
 * was made by `Router(`, or the first argument is a path string.
 * `.route(` and `.all(` on a router are returned with a null handler.
 */
export const parseRegistrations = (rawSource: string): Registration[] => {
  const source = stripComments(rawSource);
  const routers = new Set(
    [
      ...source.matchAll(
        /\b(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*(?:\w+\.)?Router\(/g
      ),
    ].map((m) => m[1])
  );
  const found: Registration[] = [];
  const call = /\b(\w+)\.(get|post|put|patch|delete|head|route|all)\(/g;
  for (const m of source.matchAll(call)) {
    const [, receiver, method] = m;
    const open = m.index + m[0].length - 1;
    const body = balanced(source, open);
    if (!body) continue;
    const args = topLevelArgs(body.inner);
    const pathFirst = /^["'`]\//.test(args[0] ?? "");
    const onRouter = routers.has(receiver);
    if (!onRouter && !pathFirst) continue;
    if (!METHODS.includes(method)) {
      found.push({ receiver, method, handler: null, raw: m[0] + body.inner });
      continue;
    }
    const last = (args.at(-1) ?? "").replace(/^controllers\./, "");
    found.push({
      receiver,
      method,
      handler: /^[A-Za-z_]\w*$/.test(last) ? last : null,
      raw: m[0] + body.inner + ")",
    });
  }
  return found;
};

const DECLARATION =
  /^(?:export\s+)?(?:async\s+)?(?:const|let|function\*?|type|interface|class|enum)\s+(\w+)/;
const TOP_LEVEL =
  /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:const|let|function|type|interface|class|enum)\s/;

/**
 * The top-level declarations of a file; each chunk ends at the next top-level
 * declaration, so a helper below a handler is not counted as the handler's code.
 */
export const parseDefinitions = (rawSource: string): Definition[] => {
  const lines = stripComments(rawSource).split("\n");
  const starts = lines.flatMap((line, i) => (TOP_LEVEL.test(line) ? [i] : []));
  return starts.flatMap((from, n) => {
    const name = lines[from].match(DECLARATION)?.[1];
    if (!name) return [];
    const to = starts[n + 1] ?? lines.length;
    return [{ name, chunk: lines.slice(from, to).join("\n") }];
  });
};

/** `export` lines the scanner cannot attribute to a named declaration. */
export const unparsedExports = (rawSource: string): string[] =>
  stripComments(rawSource)
    .split("\n")
    .filter((line) => /^export\b/.test(line) && !DECLARATION.test(line));
