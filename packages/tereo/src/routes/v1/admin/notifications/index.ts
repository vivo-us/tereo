import { PERMISSIONS } from "../../../../definitions/permissions.js";
import { requirePermission } from "../../../../middleware/auth.js";
import notificationRouter from "./notification/index.js";
import connectionsRouter from "./connections/index.js";
import { listNotifications } from "./controllers.js";
import channelsRouter from "./channels/index.js";
import { Router } from "express";

const notificationsRouter = Router();

notificationsRouter.use("/channels", channelsRouter);
notificationsRouter.use("/connections", connectionsRouter);

// After the fixed segments, so /channels and /connections are never an :id.
notificationsRouter.use("/:id", notificationRouter);

notificationsRouter.get(
  "/",
  requirePermission(PERMISSIONS.NOTIFICATIONS.READ),
  listNotifications
);

export default notificationsRouter;
