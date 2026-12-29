import type { OrgMemberRole } from "../../../../../../../prisma/generated/client/index.js";
import { getDefaultOrganizationId } from "../../../../../../utils/defaultOrganization.js";
import { formatOrganizationMember } from "../../../../../../utils/transformers.js";
import { notifyOrgMembershipChangedTx } from "../../../../../../utils/realtime.js";
import { UserType } from "../../../../../../../prisma/generated/client/index.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { requireOrgRole } from "../../../../../../utils/orgRoleAuth.js";
import { SYSTEM_USER_ID } from "../../../../../../definitions/index.js";
import { guestOrganizationId } from "../../../../../../utils/guests.js";
import { emitTx, logAuditTx } from "../../../../../../utils/outbox.js";
import { BadRequestError } from "../../../../../../utils/errors.js";
import { validateUser } from "../../../../../../utils/auth.js";
import db from "../../../../../../utils/db/index.js";
import { OrgIdParamSchema } from "../../schemas.js";
import type { Request, Response } from "express";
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
import {
  AddMemberSchema,
  IncludeDevicesSchema,
  ListMembersQuerySchema,
} from "./schemas.js";

export const listMembers = async (req: Request, res: Response) => {
  const params = validateParams(OrgIdParamSchema, req);
  await requireOrgRole("member", req, params.id);
  // getAny: memberships survive archive, so the read-only member list
  // must stay visible for archived organizations.
  await db.organizations.getAny(params.id);

  const query = validateQuery(ListMembersQuerySchema, req, {
    siblings: [IncludeDevicesSchema],
  });
  const { includeDevices } = validateQuery(IncludeDevicesSchema, req, {
    siblings: [ListMembersQuerySchema],
  });
  const { where, orderBy, direction, countWhere } = pageWindow(
    query,
    includeDevices ? {} : { user: { userType: { not: "device" } } }
  );
  const page = buildCursorPageResponse(
    await db.organizations.listMembersPage(params.id, {
      take: query.limit,
      where,
      orderBy,
      countWhere,
    }),
    query,
    { direction }
  );
  res.json({ ...page, data: page.data.map(formatOrganizationMember) });
};

export const addMember = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const params = validateParams(OrgIdParamSchema, req);
  const body = validateBody(AddMemberSchema, req);

  await db.organizations.get(params.id);
  const user = await db.users.getFromBody(body.userId);
  // Only a person who can sign in can be a member: core's system user and a
  // service's account act for every organization, and an inactive user
  // would hold a membership nobody can use.
  if (
    user.id === SYSTEM_USER_ID ||
    user.userType === UserType.service_account ||
    user.userType === UserType.device ||
    !user.isActive
  ) {
    throw new BadRequestError(
      "user_not_addable",
      "Only an active person can be added to an organization"
    );
  }

  if (user.userType === UserType.guest) {
    if (body.memberRole !== "member") {
      throw new BadRequestError(
        "guest_tier",
        "A guest can only be a member of an organization"
      );
    }
  }

  const member = await withTransaction(
    async (tx) => {
      // An owner or admin tier is authority a credential reset checks for.
      await db.users.lockAuthority(user.id, tx);
      // A membership in an archived organization does not count: that guest
      // belongs to none and may be added elsewhere.
      if (
        user.userType === UserType.guest &&
        (await guestOrganizationId(user.id, tx)) !== null
      ) {
        throw new BadRequestError(
          "user_not_addable",
          "A guest belongs to one organization only"
        );
      }
      const created = await db.organizations.addMember(
        params.id,
        body.userId,
        body.memberRole as OrgMemberRole,
        tx
      );
      await logAuditTx(tx, {
        auth,
        organizationId: params.id,
        action: "CREATE",
        entityType: "OrganizationMember",
        entityId: created.id,
        entityName: created.user.email,
        metadata: { userId: created.userId, memberRole: created.memberRole },
      });
      await emitTx(tx, {
        organizationId: getDefaultOrganizationId(),
        eventType: "tereo.auth.organization.member-added",
        entityType: "OrganizationMember",
        entityId: created.id,
        data: {
          organizationId: params.id,
          userId: created.userId,
          email: created.user.email,
          memberRole: created.memberRole,
        },
      });
      await notifyOrgMembershipChangedTx(tx, created.userId, params.id);
      return created;
    },
    { timeout: 30_000 }
  );
  res.status(201).json(formatOrganizationMember(member));
};
