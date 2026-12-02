import { getIO } from "./permissionEmitters.js";
import { logger } from "../../utils/logger.js";
import {
  orgRoom,
  sessionRoom,
  tokenRoom,
  userAccountRoom,
  userFilesRoom,
  userOrgRoom,
  userRoom,
} from "@tereo-io/sdk/realtime";

// The room names are the SDK's, which clients and app services share.
export {
  orgRoom,
  sessionRoom,
  tokenRoom,
  userAccountRoom,
  userFilesRoom,
  userOrgRoom,
  userRoom,
};

/**
 * Closes the user's sockets — those of tokens issued for `orgId` when it is
 * given. For a user deactivated, or removed from that organization: every
 * token of theirs there is dead, including ones issued without a session.
 */
export const disconnectUserSockets = (userId: string, orgId?: string) => {
  getIO()
    .in(orgId ? userOrgRoom(userId, orgId) : userRoom(userId))
    .disconnectSockets(true);
};

/** Closes the sockets of tokens issued for a deactivated organization. */
export const disconnectOrganizationSockets = (orgId: string) => {
  getIO().in(orgRoom(orgId)).disconnectSockets(true);
};

/**
 * Tells the user's clients the sessions were revoked, then closes the
 * sockets that connected with those sessions' tokens: a socket is
 * authenticated once, at the handshake, and would otherwise keep receiving
 * events. The client reconnects with a fresh token if it still has one.
 * A socket outside the account room hears only of its own session.
 */
export const notifySessionsRevoked = (userId: string, sessionIds: string[]) => {
  if (sessionIds.length === 0) return;

  const io = getIO();
  const timestamp = Date.now();

  for (const sessionId of sessionIds) {
    io.to([userAccountRoom(userId), sessionRoom(sessionId)]).emit(
      "auth:session:revoked",
      { sessionId, timestamp }
    );
  }
  io.in(sessionIds.map(sessionRoom)).disconnectSockets(true);
  logger.debug(
    `Emitted ${sessionIds.length} sessions revoked to user ${userId}`
  );
};

/** Closes the sockets that connected with these (revoked) access tokens. */
export const disconnectTokenSockets = (jtis: string[]) => {
  if (jtis.length === 0) return;
  getIO().in(jtis.map(tokenRoom)).disconnectSockets(true);
};
