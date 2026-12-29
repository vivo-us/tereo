/**
 * Codes a `DeviceClientError` carries: core's OAuth `error` codes, the device
 * client's own, or `http_<status>` for an answer without one. Open-ended, as
 * core may add codes.
 */
export type DeviceErrorCode =
  /** The person denied the request. */
  | "access_denied"
  /** The code expired before anyone approved it. */
  | "expired_token"
  | "invalid_client"
  | "unauthorized_client"
  | "invalid_grant"
  | "invalid_request"
  | "invalid_token"
  | "invalid_dpop_proof"
  | "invalid_client_metadata"
  | "temporarily_unavailable"
  | "server_error"
  | "not_enrolled"
  | "already_enrolled"
  /** The key store holds something the client cannot read. */
  | "invalid_state"
  | "invalid_discovery"
  /** Core may have registered the device, but its answer was lost; enrol again. */
  | "registration_lost"
  /** Core may have replaced the registration access token, but its answer was lost. */
  | "registration_token_lost"
  | `http_${number}`
  | (string & {});

export interface DeviceClientErrorDetails {
  status?: number;
  needsReenrolment?: boolean;
  revoked?: boolean;
}

/** An error answer from core, or the device client's own refusal. */
export class DeviceClientError extends Error {
  readonly code: DeviceErrorCode;
  readonly status?: number;
  /** Core sent the device back to enrolment (its keys were dropped): call `reenrol()`. */
  readonly needsReenrolment: boolean;
  /** Core revoked the device for good: clear the key store and enrol anew. */
  readonly revoked: boolean;

  constructor(
    code: DeviceErrorCode,
    message: string,
    details: DeviceClientErrorDetails = {}
  ) {
    super(message);
    this.name = "DeviceClientError";
    this.code = code;
    this.status = details.status;
    this.needsReenrolment = details.needsReenrolment ?? false;
    this.revoked = details.revoked ?? false;
  }
}
