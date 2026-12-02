import { PERMISSIONS } from "../../../../../../../definitions/permissions.js";
import { idempotent } from "../../../../../../../middleware/idempotency.js";
import { withEtag } from "../../../../../../../middleware/etag.js";
import { requireWebhookPermission } from "../../../middleware.js";
import * as controllers from "./controllers.js";
import { Router } from "express";

const deliveryRouter = Router({ mergeParams: true });

deliveryRouter.post(
  "/retry",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.WRITE),
  idempotent,
  controllers.retryDelivery
);

deliveryRouter.get(
  "/",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.READ),
  withEtag,
  controllers.getDelivery
);

export default deliveryRouter;
