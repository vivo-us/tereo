import { PERMISSIONS } from "../../../../../../definitions/permissions.js";
import { ifMatch, withEtag } from "../../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import { Router } from "express";
import {
  deleteLifecyclePolicy,
  getLifecyclePolicy,
  upsertLifecyclePolicy,
} from "./controllers.js";

const lifecycleRouter = Router({ mergeParams: true });

lifecycleRouter.get(
  "/",
  requirePermission(PERMISSIONS.buckets.read),
  withEtag,
  getLifecyclePolicy
);
lifecycleRouter.put(
  "/",
  requirePermission(PERMISSIONS.buckets.write),
  ifMatch(getLifecyclePolicy),
  upsertLifecyclePolicy
);
lifecycleRouter.delete(
  "/",
  requirePermission(PERMISSIONS.buckets.delete),
  deleteLifecyclePolicy
);

export default lifecycleRouter;
