import { JWT_BEARER_ASSERTION } from "../../../utils/devices/codes.js";
import { pollDeviceCode } from "../../../utils/devices/enrolment.js";
import { verifyDpopProof } from "../../../utils/devices/dpop.js";
import { logClientAuthFailure } from "../../../utils/audit.js";
import { OAuth2Error } from "../../../utils/errors.js";
import type { TokenRequestLoose } from "./schemas.js";
import db from "../../../utils/db/index.js";
import type { Request } from "express";
import {
  assertionClientId,
  verifyClientAssertion,
} from "../../../utils/devices/clientAssertion.js";
import {
  issueDeviceAccessToken,
  refusedForStatus,
} from "../../../utils/devices/tokens.js";

/**
 * RFC 8628 section 3.4: a device polls with its device code, proving with
 * DPoP that it holds the key it started with. Answers the initial access
 * token once a person approved.
 */
export const deviceCodeGrant = async (
  req: Request,
  body: TokenRequestLoose
) => {
  if (!body.client_id) {
    throw new OAuth2Error(
      "invalid_request",
      "Missing required parameter: client_id"
    );
  }
  if (!body.device_code) {
    throw new OAuth2Error(
      "invalid_request",
      "Missing required parameter: device_code"
    );
  }
  const service = await db.services.findByDeviceClientId(body.client_id);
  if (!service) {
    logClientAuthFailure(
      body.client_id,
      "Unknown client",
      body.grant_type,
      req.ip
    );
    throw new OAuth2Error(
      "invalid_client",
      "Client authentication failed",
      401
    );
  }
  const { jkt } = await verifyDpopProof(req);
  return pollDeviceCode(body.device_code, body.client_id, jkt);
};

/**
 * `client_credentials` for a device, authenticated by its `private_key_jwt`
 * assertion (RFC 7523 section 2.2). Only devices authenticate this way.
 */
export const privateKeyJwtGrant = async (body: TokenRequestLoose) => {
  if (
    body.client_assertion_type !== JWT_BEARER_ASSERTION ||
    !body.client_assertion
  ) {
    throw new OAuth2Error(
      "invalid_request",
      `client_assertion_type must be ${JWT_BEARER_ASSERTION}, with a client_assertion`
    );
  }
  if (body.grant_type !== "client_credentials") {
    throw new OAuth2Error(
      "unauthorized_client",
      "A device may only use the client_credentials grant"
    );
  }
  const clientId = assertionClientId(body.client_assertion);
  if (!clientId || (body.client_id && body.client_id !== clientId)) {
    throw new OAuth2Error(
      "invalid_client",
      "Client authentication failed",
      401
    );
  }
  const device = await db.devices.findByOAuthClientId(clientId);
  if (!device) {
    logClientAuthFailure(clientId, "Unknown client", body.grant_type);
    throw new OAuth2Error(
      "invalid_client",
      "Client authentication failed",
      401
    );
  }
  // A device sent back to enrolment has no keys left to verify against:
  // it is told so, so its client re-enrols instead of retrying. Its status
  // is all the answer gives away.
  if (device.status === "reenrolment_required") {
    throw refusedForStatus(device.status);
  }
  await verifyClientAssertion(body.client_assertion, device);
  const { token, expiresIn } = await issueDeviceAccessToken(device);
  return {
    access_token: token,
    token_type: "Bearer",
    expires_in: expiresIn,
    scope: "",
  };
};
