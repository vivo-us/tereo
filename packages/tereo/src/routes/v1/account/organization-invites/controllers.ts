import { validateQuery } from "../../../../utils/validateReq.js";
import { validateUser } from "../../../../utils/auth.js";
import { ListMyInvitesQuerySchema } from "./schemas.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";
import {
  currentEmailOf,
  formatInvites,
} from "../../../../utils/organizationInvites.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../utils/cursor.js";

/** The caller's pending invitations: those addressed to the address on their account now, not the one their token was issued with. */
export const listMyInvites = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const query = validateQuery(ListMyInvitesQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.organizationInvites.listPendingForEmail(
      await currentEmailOf(auth.userId),
      {
        take: query.limit,
        where,
        orderBy,
        countWhere,
      }
    ),
    query,
    { direction }
  );
  const formatted = await formatInvites(page.data);
  res.json({
    ...page,
    data: formatted.map((invite, i) => ({
      ...invite,
      organization: page.data[i].organization,
    })),
  });
};
