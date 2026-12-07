import { idempotent } from "../../../../../../../middleware/idempotency.js";
import { getInvite, postRevokeInvite } from "./controllers.js";
import { Router } from "express";

const inviteRouter = Router({ mergeParams: true });

// Auth checked in controllers via requireOrgRole
inviteRouter.post("/revoke", idempotent, postRevokeInvite);
inviteRouter.get("/", getInvite);

export default inviteRouter;
