import { admitsLiveEvents, allowsArea } from "../../utils/coreAccess.js";
import { bearerToken, verifyAccessToken } from "../../utils/tokens.js";
import { checkAccessToken } from "../../utils/sessions.js";
import { logger } from "../../utils/logger.js";
import { refusal } from "../refusal.js";
import type { Socket } from "socket.io";

interface ExtendedError extends Error {
  data?: unknown;
}

/** Far above any token core issues; a longer one is not worth verifying. */
const MAX_TOKEN_LENGTH = 8 * 1024;

/** `auth.token`, else the Authorization header's — whatever the client sent. */
const extractAccessToken = (socket: Socket): unknown =>
  socket.handshake.auth?.token ??
  bearerToken(socket.handshake.headers.authorization);

export const authenticateSocket = async (
  socket: Socket,
  next: (err?: ExtendedError) => void
) => {
  try {
    const token = extractAccessToken(socket);
    if (!token) {
      return next(refusal("unauthorized"));
    }
    if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) {
      return next(refusal("invalid_token"));
    }

    const payload = verifyAccessToken(token);
    if (!payload) {
      return next(refusal("invalid_token"));
    }

    const check = await checkAccessToken(payload.jti, payload.client_id);
    if (!check.active) return next(refusal("token_revoked"));
    if (check.isClientToken) {
      return next(refusal("invalid_subject"));
    }
    if (!admitsLiveEvents(check.access, check.token.client)) {
      return next(refusal("not_core_token"));
    }
    const { user, token: stored } = check;

    socket.data.userId = user.id;
    socket.data.email = user.email;
    socket.data.jti = payload.jti;
    socket.data.sid = stored.refreshTokenId ?? null;
    socket.data.exp = payload.exp;
    socket.data.orgId = stored.organizationId ?? null;
    socket.data.clientId = payload.client_id;
    // A token delegated only `core:events` hears of no more than its scopes
    // would let it read: permission changes and its own session's end.
    socket.data.accountEvents = allowsArea(check.access, "account");
    socket.data.filesEvents = allowsArea(check.access, "files");

    next();
  } catch (error) {
    logger.warn({ err: error }, "WebSocket authentication error");
    next(refusal("authentication_failed"));
  }
};
