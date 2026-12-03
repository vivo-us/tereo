import { createIdentityInvite, listIdentityInvites } from "./controllers.js";
import { idempotent } from "../../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../../middleware/auth.js";
import identityInviteRouter from "./identity-invite/index.js";
import { Router } from "express";

const identityInvitesRouter = Router({ mergeParams: true });

identityInvitesRouter.use("/:providerId", identityInviteRouter);

identityInvitesRouter.get(
  "/",
  requirePermission("tereo.users.read"),
  listIdentityInvites
);
identityInvitesRouter.post(
  "/",
  requirePermission("tereo.users.write"),
  idempotent,
  createIdentityInvite
);

export default identityInvitesRouter;
