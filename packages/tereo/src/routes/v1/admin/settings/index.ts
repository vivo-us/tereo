import { ifMatch, withEtag } from "../../../../middleware/etag.js";
import { requirePermission } from "../../../../middleware/auth.js";
import { getSettings, updateSettings } from "./controllers.js";
import { Router } from "express";

const settingsRouter = Router();

settingsRouter.get(
  "/",
  requirePermission("tereo.settings.read"),
  withEtag,
  getSettings
);
settingsRouter.patch(
  "/",
  requirePermission("tereo.settings.write"),
  ifMatch(getSettings),
  updateSettings
);

export default settingsRouter;
