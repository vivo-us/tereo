import { requirePermission } from "../../../../../../middleware/auth.js";
import { getRoleGroups } from "./controllers.js";
import { Router } from "express";

const groupsRouter = Router({ mergeParams: true });

groupsRouter.get("/", requirePermission("tereo.roles.read"), getRoleGroups);

export default groupsRouter;
