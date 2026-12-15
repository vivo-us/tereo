import { ifMatch, withEtagOf } from "../../../../../middleware/etag.js";
import { deviceVersion } from "../../../../../utils/devices/lifecycle.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { Router } from "express";
import {
  getDevice,
  moveDevice,
  renameDevice,
  requireDeviceReenrolment,
  revokeDevice,
} from "./controllers.js";

const deviceRouter = Router({ mergeParams: true });

deviceRouter.post("/move", idempotent, moveDevice);
deviceRouter.post("/require-reenrolment", idempotent, requireDeviceReenrolment);
deviceRouter.post("/revoke", idempotent, revokeDevice);

deviceRouter.get("/", withEtagOf(deviceVersion), getDevice);
deviceRouter.patch("/", ifMatch(getDevice, deviceVersion), renameDevice);

export default deviceRouter;
