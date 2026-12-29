import type { Socket } from "socket.io";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from "@tereo-io/sdk/realtime";

// The events and their payloads are the SDK's, so core and its clients agree.
export type {
  BucketAccessChangePayload,
  ClientToServerEvents,
  DeviceChangePayload,
  OrganizationChangePayload,
  PermissionChangePayload,
  ServerToClientEvents,
  SessionRevokedPayload,
} from "@tereo-io/sdk/realtime";

/** The access token a socket connected with; the socket lives as long as it. */
export interface AuthenticatedSocketData {
  userId: string;
  email: string;
  jti: string;
  /** The session (refresh token) the token was issued with, if any. */
  sid: string | null;
  /** The token's `exp`, in seconds. */
  exp: number;
  /** The organization the token was issued for, if any. */
  orgId: string | null;
  /** The client the token was issued to. */
  clientId: string;
  /**
   * The token reaches the user's account (full access, or `core:account`):
   * the socket hears of the user's other sessions and organizations.
   */
  accountEvents: boolean;
  /**
   * The token reaches core's files (full access, or `core:files*`): the
   * socket hears of the user's bucket grants.
   */
  filesEvents: boolean;
}

export type AuthenticatedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  AuthenticatedSocketData
>;
