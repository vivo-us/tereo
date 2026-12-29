import type { RequestAddress } from "./requestId.js";
import { getRequestAddress } from "./requestId.js";
import { matchesEntry } from "./originPatterns.js";
import env from "../env.js";

/**
 * The `ALTERNATE_PUBLIC_ORIGINS` origin a request addressed to `address` came
 * in at, or null. The host is the one Express reads under `trust proxy`
 * (`X-Forwarded-Host` only from a trusted proxy). A proxy that ends TLS
 * may pass the request on over http, so the other scheme is tried second.
 */
export const alternateOriginOf = (
  address: RequestAddress | undefined,
  entries: readonly string[] = env.ALTERNATE_PUBLIC_ORIGINS
): string | null => {
  if (!address?.host || entries.length === 0) return null;
  const host = address.host.toLowerCase();
  const schemes =
    address.protocol === "http" ? ["http", "https"] : ["https", "http"];
  for (const scheme of schemes) {
    const origin = `${scheme}://${host}`;
    if (entries.some((entry) => matchesEntry(entry, origin))) return origin;
  }
  return null;
};

/** The alternate origin the current request came in at, or null. */
export const requestAlternateOrigin = (): string | null =>
  alternateOriginOf(getRequestAddress());

const ORIGIN_PART = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i;

/**
 * `url` as a browser reaching core at `alternate` should see it: moved to
 * that origin when it is on `PUBLIC_URL`'s, which only core serves. A URL
 * elsewhere (a UI on its own dev server) has no known alternate and stays.
 */
export const moveToOrigin = (
  url: string,
  alternate: string | null,
  publicUrl: string = env.PUBLIC_URL
): string => {
  if (!alternate) return url;
  if (new URL(url).origin !== new URL(publicUrl).origin) return url;
  return url.replace(ORIGIN_PART, alternate);
};

/**
 * The admin UI's base URL for links in the current request's response: at
 * the alternate origin the request came in at, when core serves the UI.
 */
export const uiBaseUrl = (): string =>
  moveToOrigin(env.UI_BASE_URL, requestAlternateOrigin());

/** The share unlock page's base URL, moved as `uiBaseUrl` is. */
export const shareUiBaseUrl = (): string =>
  moveToOrigin(env.FILE_SERVICE_SHARE_UI_BASE_URL, requestAlternateOrigin());

/**
 * Whether a page at `origin` is sent credentialed CORS headers: listed in
 * `CORS_ALLOWED_ORIGINS` (exactly or by a pattern). Not an
 * `ALTERNATE_PUBLIC_ORIGINS` match: the UI there is same-origin with core
 * and needs no CORS, and a pattern would let every other origin it matches
 * read responses with the visitor's cookies.
 */
export const corsAllowsOrigin = (origin: string): boolean =>
  env.CORS_ALLOWED_ORIGINS === "*" ||
  env.CORS_ALLOWED_ORIGINS.some((entry) => matchesEntry(entry, origin));

/**
 * The `origin` option for `cors` and socket.io: `*` when so configured,
 * otherwise a check of each request's origin by `corsAllowsOrigin`.
 */
export const corsOriginOption = ():
  | "*"
  | ((
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => void) =>
  env.CORS_ALLOWED_ORIGINS === "*"
    ? "*"
    : (origin, callback) =>
        callback(null, origin !== undefined && corsAllowsOrigin(origin));
