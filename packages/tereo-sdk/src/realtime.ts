// Core's websocket (`/ws`): its events, rooms and handshake refusal codes,
// shared by core, `@tereo-io/react` and app services. Imports nothing, so a
// browser bundle can take it from `@tereo-io/sdk/realtime` alone. Every
// message is a hint to refetch: the API stays the source of truth.

/** The socket.io path on core's origin. Clients connect with `transports: ["websocket"]`. */
export const SOCKET_PATH = "/ws";

export interface PermissionChangePayload {
  reason:
    | "user_roles_changed"
    | "role_permissions_changed"
    | "role_status_changed"
    | "role_deleted"
    | "org_roles_changed"
    | "org_membership_changed";
  timestamp: number;
}

export interface SessionRevokedPayload {
  sessionId: string;
  timestamp: number;
}

export interface OrganizationChangePayload {
  reason: "membership_changed" | "roles_changed" | "org_deactivated";
  organizationId: string;
  timestamp: number;
}

export interface BucketAccessChangePayload {
  bucketName: string;
  timestamp: number;
}

/** A device the user owns or may see changed: lists and details of devices refetch. */
export interface DeviceChangePayload {
  deviceId: string;
  organizationId: string;
  /** The `tereo.auth.device.*` event it accompanies, without the prefix. */
  reason:
    | "enrolled"
    | "reenrolled"
    | "keys-rotated"
    | "updated"
    | "moved"
    | "expired"
    | "revoked";
  timestamp: number;
}

export interface ServerToClientEvents {
  "auth:permissions:changed": (payload: PermissionChangePayload) => void;
  "auth:session:revoked": (payload: SessionRevokedPayload) => void;
  "auth:organization:changed": (payload: OrganizationChangePayload) => void;
  "auth:pong": (payload: { timestamp: number }) => void;
  "files:bucket-access:changed": (payload: BucketAccessChangePayload) => void;
  "auth:devices:changed": (payload: DeviceChangePayload) => void;
}

export interface ClientToServerEvents {
  "auth:ping": () => void;
}

/** Every socket of a user. */
export const userRoom = (userId: string): string => `user:${userId}`;
/**
 * A user's sockets whose token reaches their account: events naming their
 * sessions and organizations go here, not to `userRoom`.
 */
export const userAccountRoom = (userId: string): string =>
  `user:${userId}:account`;
/** A user's sockets whose token reaches core's files: bucket grant changes. */
export const userFilesRoom = (userId: string): string => `user:${userId}:files`;
/** Every socket whose token was issued for an organization. */
export const orgRoom = (orgId: string): string => `org:${orgId}`;
/** A user's sockets whose token was issued for one organization. */
export const userOrgRoom = (userId: string, orgId: string): string =>
  `user:${userId}:org:${orgId}`;
/** The sockets connected with a session's (refresh token's) tokens. */
export const sessionRoom = (sessionId: string): string =>
  `session:${sessionId}`;
/** The sockets connected with one access token. */
export const tokenRoom = (jti: string): string => `token:${jti}`;

/**
 * Why core refused a handshake: the `connect_error`'s `message`.
 * - `unauthorized`: no access token.
 * - `invalid_token`: malformed, expired or badly signed.
 * - `token_revoked`: the token, its session or its client was revoked.
 * - `invalid_subject`: the token is a client's own, not a user's.
 * - `not_core_token`: the token was not issued for core's API.
 * - `authentication_failed`: the check itself failed; retry.
 * - `too_many_connections`: the user has too many sockets open; retry later.
 * - `shutting_down`: this core is stopping; retry later.
 * - `connection_closed`: the connection closed during the handshake.
 */
export const CONNECT_REFUSALS = [
  "unauthorized",
  "invalid_token",
  "token_revoked",
  "invalid_subject",
  "not_core_token",
  "authentication_failed",
  "too_many_connections",
  "shutting_down",
  "connection_closed",
] as const;

export type ConnectRefusal = (typeof CONNECT_REFUSALS)[number];

/** Refusals that say nothing about the token: retry later with the same one. */
export const TRANSIENT_CONNECT_REFUSALS: readonly ConnectRefusal[] = [
  "too_many_connections",
  "shutting_down",
];

/** Refusals no new token can change: stop until the user signs in again. */
export const FINAL_CONNECT_REFUSALS: readonly ConnectRefusal[] = [
  "invalid_subject",
  "not_core_token",
];
