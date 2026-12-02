import { requirePermission } from "../../../../../../middleware/auth.js";
import { deleteReportsTo, putReportsTo } from "./controllers.js";
import { ifMatch } from "../../../../../../middleware/etag.js";
import { getUser } from "../controllers.js";
import { Router } from "express";

const reportsToRouter = Router({ mergeParams: true });

reportsToRouter.put(
  "/",
  requirePermission("tereo.users.reports.write"),
  ifMatch(getUser),
  putReportsTo
);
reportsToRouter.delete(
  "/",
  requirePermission("tereo.users.reports.write"),
  deleteReportsTo
);

export default reportsToRouter;
