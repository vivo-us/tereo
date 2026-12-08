import { idempotent } from "../../../../../../../middleware/idempotency.js";
import { withEtag } from "../../../../../../../middleware/etag.js";
import { Router } from "express";
import {
  getInvite,
  postResendInvite,
  postRevokeInvite,
} from "./controllers.js";

const inviteRouter = Router({ mergeParams: true });

// Auth checked in controllers via requireOrgRole
inviteRouter.post("/revoke", idempotent, postRevokeInvite);
inviteRouter.post("/resend", idempotent, postResendInvite);
inviteRouter.get("/", withEtag, getInvite);

export default inviteRouter;
