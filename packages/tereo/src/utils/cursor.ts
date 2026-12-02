import { getRequestPath, getRequestQuery } from "./requestId.js";
import { createCursorSigner } from "./cursorSigner.js";
import { filterHash } from "./parseQueryString.js";
import env from "../env.js";

const requestFilters = (): string | undefined => {
  const query = getRequestQuery();
  return query === undefined ? undefined : filterHash(query);
};

/**
 * Signs the opaque cursors every list endpoint hands out. One key for the
 * whole service (`CURSOR_SIGNING_KEY_V{n}`), deliberately distinct from the
 * OAuth2 JWT keys — those are RSA for asymmetric token signing; this is a
 * symmetric HMAC for cursor MAC tags. A cursor is bound to the request path
 * and the filters of the list that minted it.
 */
export const {
  decodeListCursor,
  encodeListCursor,
  applyCursorToWhere,
  pageWindow,
  buildCursorPageResponse,
} = createCursorSigner({
  env,
  prefix: "CURSOR",
  listScope: getRequestPath,
  listFilters: requestFilters,
});

export { buildCursorWhere, mergeCursorWhere } from "./parseQueryString.js";
