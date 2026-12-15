import { ifMatch, withEtagOf } from "../../../../../middleware/etag.js";
import { deviceVersion } from "../../../../../utils/devices/lifecycle.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { Router } from "express";
import {
  getOwnDevice,
  renameOwnDevice,
  revokeOwnDevice,
} from "./controllers.js";

const deviceRouter = Router({ mergeParams: true });

deviceRouter.post("/revoke", idempotent, revokeOwnDevice);

deviceRouter.get("/", withEtagOf(deviceVersion), getOwnDevice);
deviceRouter.patch(
  "/",
  ifMatch(getOwnDevice, deviceVersion),
  renameOwnDevice
);

export default deviceRouter;
