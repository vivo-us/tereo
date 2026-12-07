import { idempotentNoStore } from "../../../../../../middleware/idempotency.js";
import { listInvites, postInvite } from "./controllers.js";
import inviteRouter from "./invite/index.js";
import { Router } from "express";

const invitesRouter = Router({ mergeParams: true });

invitesRouter.use("/:inviteId", inviteRouter);

// Auth checked in controllers via requireOrgRole. Creating answers with the
// link when no email carries it, so a stored replay would hold a secret.
invitesRouter.get("/", listInvites);
invitesRouter.post("/", idempotentNoStore, postInvite);

export default invitesRouter;
