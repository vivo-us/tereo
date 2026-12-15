import {
  isWildcard,
  matchesWildcard,
  wildcardOriginOf,
  wildcardProblem,
} from "./originPatterns.js";

// Schemes a browser runs or renders in the page that navigates to them. The
// login UI sends the browser to redirect URIs with `location.href`, so one of
// these would run in the UI's origin.
const SCRIPT_SCHEMES = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "blob:",
  "file:",
]);

/** False for a URI that does not parse or uses a script-capable scheme. */
export const isSafeRedirectUri = (uri: string): boolean => {
  try {
    return !SCRIPT_SCHEMES.has(new URL(uri).protocol.toLowerCase());
  } catch {
    return false;
  }
};

export const UNSAFE_REDIRECT_URI_MESSAGE =
  "Redirect URI must not use a javascript:, data:, vbscript:, blob: or file: scheme";

/**
 * Why a client's wildcard URIs among `uris` cannot be registered: each must
 * be a usable one-label pattern, and only a client with
 * `wildcardRedirectUris` may have any.
 */
export const wildcardUriProblems = (
  uris: readonly string[],
  wildcardRedirectUris: boolean
): string[] =>
  uris
    .filter(isWildcard)
    .map((uri) =>
      wildcardRedirectUris
        ? wildcardProblem(uri, "uri")
        : `${uri}: a wildcard URI needs wildcardRedirectUris on the client`
    )
    .filter((problem): problem is string => problem !== undefined);

/**
 * Whether `uri` is one of `registered`: an exact URI listed, or, when the
 * client allows wildcards, one a listed pattern matches. A pattern never
 * matches itself, whose `*` host no browser should be sent to.
 */
export const matchesRegisteredUri = (
  registered: readonly string[],
  wildcardRedirectUris: boolean,
  uri: string
): boolean =>
  registered.some((entry) =>
    isWildcard(entry)
      ? wildcardRedirectUris && matchesWildcard(entry, uri)
      : entry === uri
  );

/**
 * Whether a page at `origin` is where one of the client's redirect URIs
 * goes: a web URI's origin, or one a wildcard URI matches when the client
 * allows them.
 */
export const isRedirectOrigin = (
  client: { redirectUris: readonly string[]; wildcardRedirectUris: boolean },
  origin: string
): boolean =>
  client.redirectUris.some((uri) => {
    const pattern = wildcardOriginOf(uri);
    if (pattern) {
      return client.wildcardRedirectUris && matchesWildcard(pattern, origin);
    }
    return httpOrigin(uri) === origin;
  });

/**
 * The origin of an http(s) URI, or null for any other (a native app's
 * custom scheme has no origin a browser page could send).
 */
export const httpOrigin = (uri: string): string | null => {
  try {
    const url = new URL(uri);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
};
