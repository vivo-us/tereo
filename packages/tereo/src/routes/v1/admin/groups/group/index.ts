import { ifMatch, withEtagOf } from "../../../../../middleware/etag.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import membersRouter from "./members/index.js";
import rolesRouter from "./roles/index.js";
import scimRouter from "./scim/index.js";
import { Router } from "express";
import {
  archiveGroup,
  getGroup,
  groupVersion,
  restoreGroup,
  updateGroup,
} from "./controllers.js";

// Each controller authorizes through loadAuthorizedGroup (middleware.ts).
const groupRouter = Router({ mergeParams: true });

groupRouter.use("/members", membersRouter);
groupRouter.use("/roles", rolesRouter);
groupRouter.use("/scim", scimRouter);
groupRouter.post("/archive", idempotent, archiveGroup);
groupRouter.post("/restore", idempotent, restoreGroup);

groupRouter.get("/", withEtagOf(groupVersion), getGroup);
groupRouter.patch("/", ifMatch(getGroup, groupVersion), updateGroup);

export default groupRouter;
