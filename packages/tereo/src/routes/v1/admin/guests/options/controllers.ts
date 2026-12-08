import { refuseQuery } from "../../../../../utils/validateReq.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import env from "../../../../../env.js";
import {
  getGuestDefaultRoleIds,
  guestAssignableProblemsOf,
} from "../../../../../utils/guestRoles.js";

/**
 * What an inviter needs without tereo.roles.read: the custom roles a guest may be
 * given now, the defaults among them, and the longest expiry allowed.
 */
export const getGuestOptions = async (req: Request, res: Response) => {
  refuseQuery(req);
  const candidates = await db.roles.listGuestCandidates();
  const roles = candidates
    .filter(
      (r) =>
        guestAssignableProblemsOf(r.rolePermissions.map((rp) => rp.permission))
          .length === 0
    )
    .map(({ id, name, displayName, description }) => ({
      id,
      name,
      displayName,
      description,
    }));
  const assignable = new Set(roles.map((r) => r.id));
  const defaultRoleIds = (await getGuestDefaultRoleIds()).filter((id) =>
    assignable.has(id)
  );

  res.json({
    roles,
    defaultRoleIds,
    maxTtlSeconds: env.GUEST_MAX_TTL_SECONDS,
  });
};
