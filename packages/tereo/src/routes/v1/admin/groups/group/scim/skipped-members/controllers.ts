import { validateQuery } from "../../../../../../../utils/validateReq.js";
import { NotFoundError } from "../../../../../../../utils/errors.js";
import { ListSkippedMembersQuerySchema } from "./schemas.js";
import { loadAuthorizedGroup } from "../../middleware.js";
import db from "../../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../../utils/cursor.js";

/** Users the directory put in the group whom core could not add. */
export const listSkippedMembers = async (req: Request, res: Response) => {
  const { group } = await loadAuthorizedGroup(req, "read");
  const query = validateQuery(ListSkippedMembersQuerySchema, req);
  const link = await db.scimGroups.getLinkByGroup(group.id);
  if (!link) throw new NotFoundError("Group is not managed by SCIM");

  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.scimGroups.listSkipped(link.id, {
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: page.data.map((r) => ({
      userId: r.userId,
      email: r.user.email,
      name: r.user.name,
      reason: r.reason,
      skippedAt: r.createdAt,
    })),
  });
};
