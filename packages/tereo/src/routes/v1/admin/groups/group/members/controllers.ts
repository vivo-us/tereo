import { withTransaction } from "../../../../../../utils/transaction.js";
import { AddMembersSchema, ListMembersQuerySchema } from "./schemas.js";
import { validateUser } from "../../../../../../middleware/auth.js";
import { loadAuthorizedGroup } from "../middleware.js";
import db from "../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateBody,
  validateQuery,
  refuseQuery,
} from "../../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../utils/cursor.js";
import {
  notifyGroupChangeTx,
  addMembers as addMembersChange,
} from "../../../../../../utils/groups.js";

export const listMembers = async (req: Request, res: Response) => {
  const { group } = await loadAuthorizedGroup(req, "read");
  const query = validateQuery(ListMembersQuerySchema, req);

  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await db.groups.listMembers(group.id, {
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });
  const page = buildCursorPageResponse(result, query, { direction });
  res.json({
    ...page,
    data: page.data.map((m) => ({
      userId: m.user.id,
      email: m.user.email,
      name: m.user.name,
      isActive: m.user.isActive,
      addedAt: m.createdAt,
    })),
  });
};

/**
 * Adds users to the group. Each must be a regular user and, for an
 * organization's group, a member of it; the caller must be able to grant
 * every role the group holds.
 */
export const addMembers = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { group, grantable, callerOrgRole } = await loadAuthorizedGroup(
    req,
    "write"
  );
  const { userIds } = validateBody(AddMembersSchema, req);

  const change = await withTransaction(
    async (tx) =>
      notifyGroupChangeTx(
        tx,
        await addMembersChange(
          { mode: "admin", auth, grantable, callerOrgRole },
          group.id,
          userIds,
          tx
        )
      ),
    { timeout: 30_000 }
  );

  res.json({ added: change.added });
};
