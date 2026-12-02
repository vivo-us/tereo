import { PERMISSIONS } from "../../../../../definitions/permissions.js";
import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { requireWebhookPermission } from "../middleware.js";
import { guardArchivedWebhook } from "./middleware.js";
import deliveriesRouter from "./deliveries/index.js";
import * as controllers from "./controllers.js";
import { Router } from "express";
import {
  idempotent,
  idempotentNoStore,
} from "../../../../../middleware/idempotency.js";

const webhookRouter = Router({ mergeParams: true });

webhookRouter.use("/deliveries", deliveriesRouter);

webhookRouter.post(
  "/rotate-secret",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.ADMIN),
  guardArchivedWebhook,
  idempotentNoStore,
  controllers.rotateSecret
);
webhookRouter.post(
  "/revoke-previous-secret",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.ADMIN),
  guardArchivedWebhook,
  idempotent,
  controllers.revokePreviousSecret
);
webhookRouter.post(
  "/test",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.WRITE),
  guardArchivedWebhook,
  idempotent,
  controllers.testWebhookEndpoint
);
webhookRouter.get(
  "/stats",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.READ),
  controllers.getEndpointStats
);
webhookRouter.post(
  "/archive",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.ARCHIVE),
  idempotent,
  controllers.archiveWebhookEndpoint
);
webhookRouter.post(
  "/restore",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.ARCHIVE),
  idempotent,
  controllers.restoreWebhookEndpoint
);

webhookRouter.get(
  "/",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.READ),
  withEtag,
  controllers.getWebhookEndpoint
);
webhookRouter.patch(
  "/",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.WRITE),
  guardArchivedWebhook,
  ifMatch(controllers.getWebhookEndpoint),
  controllers.updateWebhookEndpoint
);
webhookRouter.delete(
  "/",
  requireWebhookPermission(PERMISSIONS.WEBHOOKS.DELETE),
  controllers.deleteWebhookEndpoint
);

export default webhookRouter;
