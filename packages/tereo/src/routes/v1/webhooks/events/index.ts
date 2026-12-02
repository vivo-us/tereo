import { PERMISSIONS } from "../../../../definitions/permissions.js";
import { idempotent } from "../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../middleware/auth.js";
import * as controllers from "./controllers.js";
import { Router } from "express";

const eventsRouter = Router();

eventsRouter.post(
  "/batch",
  requirePermission(PERMISSIONS.WEBHOOKS.EMIT),
  idempotent,
  controllers.batchEmitEvents
);

eventsRouter.post(
  "/",
  requirePermission(PERMISSIONS.WEBHOOKS.EMIT),
  idempotent,
  controllers.emitEvent
);

export default eventsRouter;
