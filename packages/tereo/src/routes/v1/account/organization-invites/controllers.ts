import { formatInvite } from "../../../../utils/organizationInvites.js";
import { validateQuery } from "../../../../utils/validateReq.js";
import { validateUser } from "../../../../utils/auth.js";
import { ListMyInvitesQuerySchema } from "./schemas.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";

/** The caller's pending invitations: those addressed to the address on their account. */
export const listMyInvites = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListMyInvitesQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.organizationInvites.listPendingForEmail(auth.email, {
      take: query.limit,
      where,
      orderBy,
      countWhere,
    }),
    query,
    { direction }
  );
  res.json({
    ...page,
    data: page.data.map((invite) => ({
      ...formatInvite(invite),
      organization: invite.organization,
    })),
  });
};
