import { ListGroupRolesQuerySchema, SetGroupRolesSchema } from "./schemas.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { validateUser } from "../../../../../../middleware/auth.js";
import { getGroup, groupVersion } from "../controllers.js";
import { loadAuthorizedGroup } from "../middleware.js";
import db from "../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateBody,
  validateQuery,
  refuseQuery,
} from "../../../../../../utils/validateReq.js";
import {
  assertIfMatch,
  withParentEtag,
} from "../../../../../../middleware/etag.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../../utils/cursor.js";
import {
  notifyGroupChangeTx,
  setGroupRoles as setGroupRolesChange,
} from "../../../../../../utils/groups.js";

/**
 * A page of the roles the group holds, archived, inactive or retired ones
 * included, with the group's ETag: the version holding them. A reader of
 * every page compares each page's ETag with the first's.
 */
export const listGroupRoles = async (req: Request, res: Response) => {
  const { group } = await loadAuthorizedGroup(req, "read");
  const query = validateQuery(ListGroupRolesQuerySchema, req);
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const result = await withParentEtag(req, res, getGroup, groupVersion, () =>
    db.groups.listRolesPage(group.id, {
      take: query.limit,
      where,
      orderBy,
      countWhere,
    })
  );
  res.json(buildCursorPageResponse(result, query, { direction }));
};

/**
 * Makes the group's roles exactly `roleIds`. The caller must be able to grant
 * each role added and take away each role removed.
 */
export const setGroupRoles = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { group, grantable, callerOrgRole } = await loadAuthorizedGroup(
    req,
    "write"
  );
  const { roleIds } = validateBody(SetGroupRolesSchema, req);

  const change = await withTransaction(
    async (tx) =>
      notifyGroupChangeTx(
        tx,
        await setGroupRolesChange(
          {
            mode: "admin",
            auth,
            grantable,
            callerOrgRole,
            locked: () => assertIfMatch(req, tx, async () => {}),
          },
          group.id,
          roleIds,
          tx
        )
      ),
    { timeout: 30_000 }
  );

  res.json({
    roles: await db.groups.listRoles(group.id),
    added: change.added,
    removed: change.removed,
  });
};
