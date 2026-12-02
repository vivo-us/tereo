import { getSettings, settingsVersion, updateSettings } from "./controllers.js";
import { ifMatch, withEtagOf } from "../../../../middleware/etag.js";
import { requirePermission } from "../../../../middleware/auth.js";
import { Router } from "express";

const settingsRouter = Router();

settingsRouter.get(
  "/",
  requirePermission("tereo.settings.read"),
  withEtagOf(settingsVersion),
  getSettings
);
settingsRouter.patch(
  "/",
  requirePermission("tereo.settings.write"),
  ifMatch(getSettings, settingsVersion),
  updateSettings
);

export default settingsRouter;
