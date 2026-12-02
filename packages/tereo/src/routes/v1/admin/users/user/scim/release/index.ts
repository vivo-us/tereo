import { requirePermission } from "../../../../../../../middleware/auth.js";
import { ifMatch } from "../../../../../../../middleware/etag.js";
import { getUser, userVersion } from "../../controllers.js";
import { releaseUser } from "./controllers.js";
import { Router } from "express";

const releaseRouter = Router({ mergeParams: true });

releaseRouter.put(
  "/",
  requirePermission("tereo.users.write"),
  ifMatch(getUser, userVersion),
  releaseUser
);

export default releaseRouter;
