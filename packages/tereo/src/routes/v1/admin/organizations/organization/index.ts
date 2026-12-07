import { guardArchivedOrganization, requireOrgMember } from "./middleware.js";
import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import invitesRouter from "./invites/index.js";
import membersRouter from "./members/index.js";
import { Router } from "express";
import {
  archiveOrganization,
  getOrganization,
  restoreOrganization,
  updateOrganization,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.use(requireOrgMember);
router.use(guardArchivedOrganization);

router.use("/invites", invitesRouter);
router.use("/members", membersRouter);

// Archive / restore are platform-admin operations. There is no delete:
// history (audit entries, buckets, webhooks) references organizations.
router.post(
  "/archive",
  requirePermission("tereo.organizations.archive"),
  idempotent,
  archiveOrganization
);
router.post(
  "/restore",
  requirePermission("tereo.organizations.archive"),
  idempotent,
  restoreOrganization
);

// Route-specific tiers checked in controllers via requireOrgRole (the
// router guard above only enforces the member-tier floor)
router.get("/", withEtag, getOrganization);
router.patch("/", ifMatch(getOrganization), updateOrganization);

export default router;
