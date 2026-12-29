import { deviceAuthorizationIp } from "../../../middleware/rateLimit.js";
import { verifyDpopProof } from "../../../utils/devices/dpop.js";
import { DeviceAuthorizationRequestSchema } from "./schemas.js";
import { validateBody } from "../../../utils/validateReq.js";
import { OAuth2Error } from "../../../utils/errors.js";
import type { Request, Response } from "express";
import db from "../../../utils/db/index.js";
import {
  enrolmentServiceOf,
  startDeviceAuthorization,
} from "../../../utils/devices/enrolment.js";

/**
 * RFC 8628 section 3.1: a device asks to be enrolled. Its DPoP proof (a
 * Tereo extension of RFC 9449) names the key every later step must come from.
 */
export const deviceAuthorizationHandler = async (
  req: Request,
  res: Response
) => {
  const body = validateBody(DeviceAuthorizationRequestSchema, req);
  await deviceAuthorizationIp.check(req, body.client_id);

  const enrolment = await enrolmentServiceOf(body.client_id);
  if (!enrolment) {
    throw new OAuth2Error(
      "invalid_client",
      "Unknown device enrolment client",
      401
    );
  }
  const { jkt } = await verifyDpopProof(req);

  if (body.device_id) {
    const device = await db.devices.findById(body.device_id);
    if (
      !device ||
      device.serviceId !== enrolment.service.id ||
      device.status !== "reenrolment_required"
    ) {
      throw new OAuth2Error(
        "invalid_request",
        "device_id names no device of this service awaiting re-enrolment"
      );
    }
  }

  res.json(
    await startDeviceAuthorization({
      serviceId: enrolment.service.id,
      jkt,
      deviceName: body.device_name ?? null,
      deviceDescription: body.device_description ?? null,
      softwareId: body.software_id ?? null,
      softwareVersion: body.software_version ?? null,
      deviceId: body.device_id ?? null,
      ipAddress: req.ip ?? null,
    })
  );
};
