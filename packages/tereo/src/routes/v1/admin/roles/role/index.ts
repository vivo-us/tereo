import { ifMatch, withEtag } from "../../../../../middleware/etag.js";
import { idempotent } from "../../../../../middleware/idempotency.js";
import { requirePermission } from "../../../../../middleware/auth.js";
import { guardArchivedRole } from "./middleware.js";
import groupsRouter from "./groups/index.js";
import usersRouter from "./users/index.js";
import { Router } from "express";
import {
  archiveRole,
  deleteRole,
  duplicateRole,
  getRole,
  restoreRole,
  setRolePermissions,
  updateRole,
} from "./controllers.js";

const router = Router({ mergeParams: true });

router.use("/users", usersRouter);
router.use("/groups", groupsRouter);

router.put(
  "/permissions",
  requirePermission("tereo.roles.write"),
  guardArchivedRole,
  ifMatch(getRole),
  setRolePermissions
);
router.post(
  "/duplicate",
  requirePermission("tereo.roles.write"),
  guardArchivedRole,
  idempotent,
  duplicateRole
);
router.post(
  "/archive",
  requirePermission("tereo.roles.archive"),
  guardArchivedRole,
  idempotent,
  archiveRole
);
router.post(
  "/restore",
  requirePermission("tereo.roles.archive"),
  guardArchivedRole,
  idempotent,
  restoreRole
);

router.get("/", requirePermission("tereo.roles.read"), withEtag, getRole);
router.patch(
  "/",
  requirePermission("tereo.roles.write"),
  guardArchivedRole,
  ifMatch(getRole),
  updateRole
);
router.delete(
  "/",
  requirePermission("tereo.roles.delete"),
  guardArchivedRole,
  deleteRole
);

export default router;
