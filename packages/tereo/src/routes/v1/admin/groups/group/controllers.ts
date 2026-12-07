import { withTransaction } from "../../../../../utils/transaction.js";
import { formatGroup } from "../../../../../utils/transformers.js";
import { assertIfMatch } from "../../../../../middleware/etag.js";
import { validateUser } from "../../../../../middleware/auth.js";
import { loadAuthorizedGroup } from "./middleware.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import { UpdateGroupSchema } from "./schemas.js";
import {
  validateBody,
  refuseQuery,
  refuseBody,
} from "../../../../../utils/validateReq.js";
import {
  notifyGroupChangeTx,
  archiveGroup as archiveGroupChange,
  restoreGroup as restoreGroupChange,
  updateGroup as updateGroupChange,
} from "../../../../../utils/groups.js";

const withMemberCount = async (group: Parameters<typeof formatGroup>[0]) =>
  formatGroup(
    group,
    (await db.groups.countMembers([group.id])).get(group.id) ?? 0,
    (await db.scimGroups.summariesForGroups([group.id])).get(group.id)
  );

/**
 * What a group's ETag covers: the group as `GET` shows it, less its member
 * counts, which change with its members rather than with an edit of it; and
 * its roles, which `PUT /roles` changes and `GET` doesn't show.
 */
export const groupVersion = async (representation: unknown) => {
  const {
    memberCount: _memberCount,
    skippedMemberCount: _skippedMemberCount,
    ...group
  } = representation as Awaited<ReturnType<typeof withMemberCount>>;
  const roles = await db.groups.listRoles(group.id);
  return { group, roleIds: roles.map((r) => r.id) };
};

export const getGroup = async (req: Request, res: Response) => {
  refuseQuery(req);
  const { group } = await loadAuthorizedGroup(req, "read");
  res.json(await withMemberCount(group));
};

export const updateGroup = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { group, grantable, callerOrgRole } = await loadAuthorizedGroup(
    req,
    "write"
  );
  const body = validateBody(UpdateGroupSchema, req);

  const change = await withTransaction(async (tx) =>
    notifyGroupChangeTx(
      tx,
      await updateGroupChange(
        {
          mode: "admin",
          auth,
          grantable,
          callerOrgRole,
          locked: () => assertIfMatch(req, tx, async () => {}),
        },
        group.id,
        body,
        tx
      )
    )
  );

  res.json(await withMemberCount(change.group));
};

export const archiveGroup = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { group, grantable, callerOrgRole } = await loadAuthorizedGroup(
    req,
    "archive"
  );

  const change = await withTransaction(
    async (tx) =>
      notifyGroupChangeTx(
        tx,
        await archiveGroupChange(
          { mode: "admin", auth, grantable, callerOrgRole },
          group.id,
          tx
        )
      ),
    { timeout: 30_000 }
  );

  res.json(await withMemberCount(change.group));
};

export const restoreGroup = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { group, grantable, callerOrgRole } = await loadAuthorizedGroup(
    req,
    "archive"
  );

  const change = await withTransaction(
    async (tx) =>
      notifyGroupChangeTx(
        tx,
        await restoreGroupChange(
          { mode: "admin", auth, grantable, callerOrgRole },
          group.id,
          tx
        )
      ),
    { timeout: 30_000 }
  );

  res.json(await withMemberCount(change.group));
};
