import { listGroupRoles, setGroupRoles } from "./controllers.js";
import { ifMatch } from "../../../../../../middleware/etag.js";
import { getGroup } from "../controllers.js";
import { Router } from "express";

const rolesRouter = Router({ mergeParams: true });

rolesRouter.get("/", listGroupRoles);
rolesRouter.put("/", ifMatch(getGroup), setGroupRoles);

export default rolesRouter;
