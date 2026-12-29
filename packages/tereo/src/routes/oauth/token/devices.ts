import { pollDeviceCode } from "../../../utils/devices/enrolment.js";
import { verifyDpopProof } from "../../../utils/devices/dpop.js";
import { logClientAuthFailure } from "../../../utils/audit.js";
import { OAuth2Error } from "../../../utils/errors.js";
import type { TokenRequestLoose } from "./schemas.js";
import db from "../../../utils/db/index.js";
import type { Request } from "express";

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
