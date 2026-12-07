import { listMyInvites } from "./controllers.js";
import inviteRouter from "./invite/index.js";
import { Router } from "express";

const organizationInvitesRouter = Router();

organizationInvitesRouter.use("/:inviteId", inviteRouter);

organizationInvitesRouter.get("/", listMyInvites);

export default organizationInvitesRouter;
