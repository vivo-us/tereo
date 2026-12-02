import { requirePermission } from "../../../../../middleware/auth.js";
import { guardArchivedRole } from "./middleware.js";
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

router.put(
  "/permissions",
  requirePermission("tereo.roles.write"),
  guardArchivedRole,
  setRolePermissions
);
router.post(
  "/duplicate",
  requirePermission("tereo.roles.write"),
  guardArchivedRole,
  duplicateRole
);
router.post(
  "/archive",
  requirePermission("tereo.roles.archive"),
  guardArchivedRole,
  archiveRole
);
router.post(
  "/restore",
  requirePermission("tereo.roles.archive"),
  guardArchivedRole,
  restoreRole
);

router.get("/", requirePermission("tereo.roles.read"), getRole);
router.patch(
  "/",
  requirePermission("tereo.roles.write"),
  guardArchivedRole,
  updateRole
);
router.delete(
  "/",
  requirePermission("tereo.roles.delete"),
  guardArchivedRole,
  deleteRole
);

export default router;
