import { CreateInviteSchema, ListInvitesQuerySchema } from "./schemas.js";
import { requireOrgRole } from "../../../../../../utils/orgRoleAuth.js";
import { ForbiddenError } from "../../../../../../utils/errors.js";
import { refundOrLog } from "../../../../../../utils/rateLimit.js";
import { validateUser } from "../../../../../../utils/auth.js";
import db from "../../../../../../utils/db/index.js";
import { OrgIdParamSchema } from "../../schemas.js";
import type { Request, Response } from "express";
import {
  createInvite,
  formatInvites,
  mayInviteAs,
} from "../../../../../../utils/organizationInvites.js";
import {
  organizationInviteAddress,
  organizationInviteInviter,
} from "../../../../../../middleware/rateLimit.js";
import {
  validateBody,
  validateParams,
  validateQuery,
  refuseQuery,
} from "../../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../utils/cursor.js";

export const postInvite = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const params = validateParams(OrgIdParamSchema, req);
  const body = validateBody(CreateInviteSchema, req);
  const callerRole = await requireOrgRole("admin", req, params.id);
  if (!mayInviteAs(callerRole, body.role)) {
    throw new ForbiddenError(
      `You cannot invite someone as ${body.role}: that is above your own role`
    );
  }

  await organizationInviteInviter.check(req);
  try {
    await organizationInviteAddress.check(req, `${params.id}:${body.email}`);
  } catch (err) {
    // Nothing was sent, so the inviter keeps the point the check above spent.
    await refundOrLog(organizationInviteInviter, req);
    throw err;
  }

  const invite = await createInvite({
    auth,
    organizationId: params.id,
    email: body.email,
    role: body.role,
  });
  res.status(201).json(invite);
};

export const listInvites = async (req: Request, res: Response) => {
  const params = validateParams(OrgIdParamSchema, req);
  await requireOrgRole("admin", req, params.id);

  const query = validateQuery(ListInvitesQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.organizationInvites.listForOrganization(params.id, {
      take: query.limit,
      where,
      orderBy,
      countWhere,
    }),
    query,
    { direction }
  );
  res.json({ ...page, data: await formatInvites(page.data) });
};
