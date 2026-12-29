import { getPublicSuffix } from "tldts";

// A `*` stands for one DNS label of a host, and only its first: in
// `https://*.preview.example.com/callback` it matches `abc`, never `a.b` or
// nothing. Used for development clients' redirect URIs (a client with
// `wildcardRedirectUris`), `CORS_ALLOWED_ORIGINS` and
// `ALTERNATE_PUBLIC_ORIGINS`.

const PATTERN = /^(https?):\/\/\*\.([^/?#]*)(.*)$/s;

// Lowercase, as browsers serialize an origin's host.
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// Stands in for the `*` while the pattern is parsed as a URL.
const PLACEHOLDER = "wildcard-label";

const isLocalhost = (host: string) =>
  host === "localhost" || host.endsWith(".localhost");

// A `*` before the path: in the host (or user info or port, which
// wildcardProblem refuses). In an exact URI a `*` in the path or query is an
// ordinary character; in a pattern wildcardProblem refuses a second one.
const AUTHORITY_STAR = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*\*/i;

/** Whether a configured value is a pattern rather than an exact URI. */
export const isWildcard = (value: string): boolean =>
  AUTHORITY_STAR.test(value);

/**
 * Why `pattern` is not a usable one-label wildcard, or undefined when it is.
 * An `origin` pattern is a scheme and host (and port) alone; a `uri` one may
 * go on with a path and query, which then match exactly. The host part must
 * be written as a browser would send it (lowercase, no default port), the
 * scheme must be https except under `localhost`, and the `*` must stand
 * under at least two labels that are not a public suffix (`*.co.uk`,
 * `*.github.io`), so it covers one site's subdomains and nobody else's.
 */
export const wildcardProblem = (
  pattern: string,
  kind: "origin" | "uri"
): string | undefined => {
  const match = PATTERN.exec(pattern);
  if (!match) {
    return `${pattern}: a * may only stand for the first label of the host, as in https://*.example.com`;
  }
  const [, scheme, hostPort, rest] = match as unknown as [
    string,
    string,
    string,
    string,
  ];
  if (hostPort.includes("*") || rest.includes("*")) {
    return `${pattern}: only one *, for the first label of the host`;
  }
  if (kind === "origin" && rest !== "") {
    return `${pattern}: an origin has no path, query or fragment`;
  }
  const written = `${scheme}://${PLACEHOLDER}.${hostPort}`;
  let url: URL;
  try {
    url = new URL(`${written}${rest}`);
  } catch {
    return `${pattern}: not a valid URL`;
  }
  if (url.origin !== written) {
    return `${pattern}: write the host in lowercase, without user info or a default port`;
  }
  const host = url.hostname.slice(PLACEHOLDER.length + 1);
  // The URL keeps a trailing dot that tldts drops, so `*.com.` would pass
  // the public suffix check below while matching `evil.com.`.
  if (host.split(".").includes("")) {
    return `${pattern}: the host must not end in a dot or have an empty label`;
  }
  if (isLocalhost(host)) return undefined;
  if (scheme !== "https") {
    return `${pattern}: a wildcard must use https (http only under localhost)`;
  }
  if (host.split(".").length < 2) {
    return `${pattern}: a * must stand under at least two labels, as in *.example.com`;
  }
  if (getPublicSuffix(host, { allowPrivateDomains: true }) === host) {
    return `${pattern}: ${host} is a public suffix`;
  }
  return undefined;
};

/**
 * Whether `value` is `pattern` with its `*` replaced by one lowercase DNS
 * label. Compared as strings, so everything after the label matches exactly.
 */
export const matchesWildcard = (pattern: string, value: string): boolean => {
  const match = PATTERN.exec(pattern);
  if (!match) return false;
  const prefix = `${match[1]}://`;
  const suffix = pattern.slice(prefix.length + 1);
  if (value.length <= prefix.length + suffix.length) return false;
  if (!value.startsWith(prefix) || !value.endsWith(suffix)) return false;
  return LABEL.test(value.slice(prefix.length, value.length - suffix.length));
};

/** `entry` is `value`, or a wildcard that matches it. */
export const matchesEntry = (entry: string, value: string): boolean =>
  entry === value || (isWildcard(entry) && matchesWildcard(entry, value));

/**
 * The origin pattern of a wildcard redirect URI (`https://*.example.com` for
 * `https://*.example.com/callback`), or null for any other.
 */
export const wildcardOriginOf = (pattern: string): string | null => {
  const match = PATTERN.exec(pattern);
  return match ? `${match[1]}://*.${match[2]}` : null;
};

/**
 * Why `value` is not an exact origin (`https://host[:port]`, no path), or
 * undefined when it is.
 */
export const exactOriginProblem = (value: string): string | undefined => {
  try {
    return new URL(value).origin === value
      ? undefined
      : `${value}: not an origin (scheme and host, no trailing slash or path)`;
  } catch {
    return `${value}: not a valid URL`;
  }
};
