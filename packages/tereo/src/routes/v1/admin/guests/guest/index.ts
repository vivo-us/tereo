import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import passwordSetupLinkRouter from "./password-setup-link/index.js";
import { getGuest, updateGuest } from "./controllers.js";
import { Router } from "express";

const guestRouter = Router({ mergeParams: true });

guestRouter.use("/password-setup-link", passwordSetupLinkRouter);

guestRouter.get(
  "/",
  requirePermission("tereo.users.guests.read"),
  withEtag,
  getGuest
);
guestRouter.patch(
  "/",
  requirePermission("tereo.users.guests.write"),
  ifMatch(getGuest),
  updateGuest
);

export default guestRouter;
