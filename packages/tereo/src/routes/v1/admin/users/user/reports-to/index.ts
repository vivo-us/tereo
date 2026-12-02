import { requirePermission } from "../../../../../../middleware/auth.js";
import { ifMatch } from "../../../../../../middleware/etag.js";
import { userVersion } from "../controllers.js";
import { Router } from "express";
import {
  deleteReportsTo,
  getUserIfReadable,
  putReportsTo,
} from "./controllers.js";

const reportsToRouter = Router({ mergeParams: true });

reportsToRouter.put(
  "/",
  requirePermission("tereo.users.reports.write"),
  ifMatch(getUserIfReadable, userVersion, { unreadableSkips: true }),
  putReportsTo
);
reportsToRouter.delete(
  "/",
  requirePermission("tereo.users.reports.write"),
  deleteReportsTo
);

export default reportsToRouter;
