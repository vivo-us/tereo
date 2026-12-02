import { idempotent } from "../../../../../../middleware/idempotency.js";
import { addMembers, listMembers } from "./controllers.js";
import memberRouter from "./member/index.js";
import { Router } from "express";

const membersRouter = Router({ mergeParams: true });

membersRouter.use("/:userId", memberRouter);

membersRouter.get("/", listMembers);
membersRouter.post("/", idempotent, addMembers);

export default membersRouter;
