import { registerDeviceTx } from "../../../utils/devices/enrolment.js";
import { parseDevicePolicy } from "../../../utils/devices/policy.js";
import { verifyDpopProof } from "../../../utils/devices/dpop.js";
import { withTransaction } from "../../../utils/transaction.js";
import { hashCode } from "../../../utils/devices/codes.js";
import type { Request, Response } from "express";
import db from "../../../utils/db/index.js";
import {
  invalidDpopToken,
  newRegistrationToken,
  parseRegistration,
  registrationResponse,
  requireDpopToken,
} from "../../../utils/devices/registration.js";

/**
 * RFC 7591: registers the device an approved enrolment stands for, with the
 * single-use initial access token that enrolment issued (only ever as
 * `DPoP`, with a proof from the key it was approved for). A re-enrolment
 * registers into the existing device.
 */
export const registerHandler = async (req: Request, res: Response) => {
  const token = requireDpopToken(req);
  const request = await db.deviceAuthorizations.findByInitialTokenHash(
    hashCode(token)
  );
  const now = new Date();
  if (
    !request ||
    request.initialTokenUsedAt ||
    !request.initialTokenExpiresAt ||
    request.initialTokenExpiresAt <= now
  ) {
    throw invalidDpopToken("Unknown, used or expired initial access token");
  }
  const { jkt } = await verifyDpopProof(req, {
    accessToken: token,
    status: 401,
  });
  if (jkt !== request.jkt) {
    throw invalidDpopToken(
      "The DPoP proof is not from the key the enrolment was approved for"
    );
  }
  const policy = parseDevicePolicy(request.service.devicePolicy);
  if (!policy || !request.service.isActive) {
    throw invalidDpopToken("The service no longer enrols devices");
  }
  const metadata = await parseRegistration(req.body, policy, request.jkt);

  const registration = newRegistrationToken();
  const { device } = await withTransaction(async (tx) => {
    if (
      !(await db.deviceAuthorizations.spendInitialToken(request.id, now, tx))
    ) {
      throw invalidDpopToken("Unknown, used or expired initial access token");
    }
    return registerDeviceTx(tx, request, policy, metadata, registration.hash);
  });

  res.status(201).json(registrationResponse(device, registration.token));
};
