import type { DeviceAuthorizationRow } from "../../../../../utils/db/deviceAuthorizations.js";
import { enrolmentRights } from "../../../../../utils/devices/access.js";
import { PERMISSIONS } from "../../../../../definitions/permissions.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { hasPermission } from "../../../../../utils/permissions.js";
import { validateUser } from "../../../../../middleware/auth.js";
import { refundOrLog } from "../../../../../utils/rateLimit.js";
import { logAuditTx } from "../../../../../utils/outbox.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  formatDevice,
  ownerOf,
} from "../../../../../utils/devices/lifecycle.js";
import {
  parseDevicePolicy,
  type DevicePolicy,
} from "../../../../../utils/devices/policy.js";
import {
  deviceUserCodeIp,
  deviceUserCodeUser,
} from "../../../../../middleware/rateLimit.js";
import {
  lockAndCountOwnerSlotTx,
  ownerLimit,
} from "../../../../../utils/devices/limits.js";
import {
  formatUserCode,
  hashCode,
  normalizeUserCode,
} from "../../../../../utils/devices/codes.js";
import {
  refuseBody,
  refuseQuery,
  validateBody,
  validateParams,
  validateQuery,
} from "../../../../../utils/validateReq.js";
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../../../utils/errors.js";
import {
  ApproveDeviceSchema,
  DeviceApprovalParamsSchema,
  DeviceApprovalQuerySchema,
} from "./schemas.js";

const notFound = () =>
  new NotFoundError("No pending device request has this code");

/**
 * Refuses a request the code names that can no longer be decided: 409
 * `already_decided` once approved or denied, 410 `expired_token` past its
 * ten minutes. Only a code that matched gets these; it still counted as a
 * wrong one, so telling them apart helps no guesser.
 */
const assertPending = (request: { status: string; expiresAt: Date }) => {
  if (request.status !== "pending") {
    throw new ConflictError(
      "This device request was already approved or denied",
      "already_decided"
    );
  }
  if (request.expiresAt <= new Date()) {
    throw new AppError(410, "expired_token", "This device request expired");
  }
};

/**
 * The pending request the URL's user code names. Every lookup spends an
 * attempt against the caller and their address before the code is read,
 * atomically, so concurrent guesses cannot all pass a check made before any
 * failed (RFC 8628 section 5.1); a code that names a pending request gives
 * both back. Past either limit, 429. An unknown code is 404 `not_found`.
 */
const pendingRequest = async (
  req: Request
): Promise<{ request: DeviceAuthorizationRow; policy: DevicePolicy }> => {
  const auth = validateUser(req);
  if (auth.userType === "device") {
    throw new ForbiddenError("A device cannot approve devices");
  }
  const { userCode } = validateParams(DeviceApprovalParamsSchema, req);
  await deviceUserCodeUser.check(req, auth.userId);
  try {
    await deviceUserCodeIp.check(req);
  } catch (err) {
    await refundOrLog(deviceUserCodeUser, req, auth.userId);
    throw err;
  }
  const code = normalizeUserCode(userCode);
  const request = code
    ? await db.deviceAuthorizations.findByUserCodeHash(hashCode(code))
    : null;
  const policy = request
    ? parseDevicePolicy(request.service.devicePolicy)
    : null;
  if (!request || !policy) throw notFound();
  assertPending(request);
  await refundOrLog(deviceUserCodeUser, req, auth.userId);
  await refundOrLog(deviceUserCodeIp, req);
  return { request, policy };
};

/** The re-enrolled device, while it still awaits re-enrolment. */
const reenrolledDevice = async (request: DeviceAuthorizationRow) => {
  if (!request.deviceId) return null;
  const device = await db.devices.getById(request.deviceId);
  if (device.status !== "reenrolment_required") {
    throw new ConflictError(
      "This device no longer awaits re-enrolment",
      "device_not_awaiting_reenrolment"
    );
  }
  return device;
};

/** The most organizations the approval page lists to a global admin. */
const ADMIN_ORGANIZATIONS_LISTED = 100;

/**
 * The organizations the caller may enrol the request into, with their
 * rights there, and whether more matched than are listed. A global
 * `tereo.devices.write` admin may enrol in any active organization: up to
 * 100 of them by name, narrowed by `search`; anyone else, their own.
 */
const enrolmentOrganizations = async (
  auth: ReturnType<typeof validateUser>,
  policy: DevicePolicy,
  search: string | undefined
) => {
  const organizations = [];
  if (hasPermission(auth.permissions, PERMISSIONS.DEVICES.WRITE)) {
    const page = await db.organizations.searchActive({
      userId: auth.userId,
      membersOnly: false,
      take: ADMIN_ORGANIZATIONS_LISTED,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { slug: { contains: search, mode: "insensitive" } },
            ],
          }
        : undefined,
    });
    for (const org of page.data) {
      const rights = org.memberRole
        ? await enrolmentRights(auth, org.id, policy)
        : { maySelfEnrol: false, mayEnrolOthers: true };
      organizations.push({
        id: org.id,
        name: org.name,
        slug: org.slug,
        ...rights,
      });
    }
    return { organizations, hasMore: page.hasMore };
  }
  const memberships = (
    await db.organizations.getUserOrganizations(auth.userId)
  ).filter(
    (o) =>
      o.isActive &&
      (!search ||
        `${o.name}\n${o.slug}`.toLowerCase().includes(search.toLowerCase()))
  );
  for (const org of memberships) {
    const rights = await enrolmentRights(auth, org.id, policy);
    if (rights.maySelfEnrol || rights.mayEnrolOthers) {
      organizations.push({
        id: org.id,
        name: org.name,
        slug: org.slug,
        ...rights,
      });
    }
  }
  return { organizations, hasMore: false };
};

/** What the approval page shows: the request, as the device reported it. */
export const getDeviceApproval = async (req: Request, res: Response) => {
  const { search } = validateQuery(DeviceApprovalQuerySchema, req);
  const auth = validateUser(req);
  const { request, policy } = await pendingRequest(req);
  const device = await reenrolledDevice(request);

  let listed: Awaited<ReturnType<typeof enrolmentOrganizations>>;
  if (device) {
    const rights = await enrolmentRights(auth, device.organizationId, policy);
    listed = {
      organizations:
        rights.maySelfEnrol || rights.mayEnrolOthers
          ? [
              {
                id: device.organization.id,
                name: device.organization.name,
                slug: device.organization.slug,
                ...rights,
              },
            ]
          : [],
      hasMore: false,
    };
  } else {
    listed = await enrolmentOrganizations(auth, policy, search);
  }

  res.json({
    userCode: formatUserCode(
      normalizeUserCode(
        validateParams(DeviceApprovalParamsSchema, req).userCode
      )!
    ),
    status: request.status,
    service: {
      id: request.service.id,
      slug: request.service.slug,
      name: policy.name || request.service.name,
    },
    deviceName: request.deviceName,
    deviceDescription: request.deviceDescription,
    softwareId: request.softwareId ?? device?.softwareId ?? null,
    softwareVersion: request.softwareVersion ?? device?.softwareVersion ?? null,
    // What the device will be able to do in its organization: a new one gets
    // the service's default device roles, a re-enrolled one keeps its own.
    roles: (
      await db.roles.describeOrgRoles(
        device
          ? (
              await db.organizations.getMemberRoles(
                device.organizationId,
                device.userId
              )
            ).map((a) => a.roleId)
          : policy.defaultRoleIds
      )
    ).map((r) => ({
      name: r.name,
      displayName: r.displayName,
      description: r.description,
      permissions: r.rolePermissions.map((rp) => rp.permission),
    })),
    ipAddress: request.ipAddress,
    location: null,
    requestedAt: request.createdAt.toISOString(),
    expiresAt: request.expiresAt.toISOString(),
    ownerTypes: policy.ownerTypes,
    reenrolment: device ? formatDevice(device) : null,
    otherPendingRequests: device
      ? await db.deviceAuthorizations.countOtherPendingForDevice(
          device.id,
          request.id,
          new Date()
        )
      : 0,
    organizations: listed.organizations,
    organizationsHasMore: listed.hasMore,
  });
};

/**
 * Approves the request for an organization and owner the caller may enrol
 * for; a re-enrolment keeps the device's. The device then gets its initial
 * access token on its next poll.
 */
export const approveDeviceApproval = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const body = validateBody(ApproveDeviceSchema, req);
  const { request, policy } = await pendingRequest(req);
  const device = await reenrolledDevice(request);

  let organizationId: string;
  let owner:
    { type: "user"; id: string } | { type: "organization"; id: string };
  if (device) {
    organizationId = device.organizationId;
    owner = ownerOf(device);
  } else {
    if (!body.organizationId || !body.owner) {
      throw new BadRequestError(
        "invalid_request",
        "organizationId and owner are required"
      );
    }
    organizationId = body.organizationId;
    owner =
      body.owner.type === "user"
        ? { type: "user", id: body.owner.userId }
        : { type: "organization", id: organizationId };
  }

  if (!policy.ownerTypes.includes(owner.type) && !device) {
    throw new BadRequestError(
      "device_owner_type",
      `This app's devices cannot be owned by ${owner.type === "user" ? "a person" : "an organization"}`
    );
  }
  const rights = await enrolmentRights(auth, organizationId, policy);
  const self = owner.type === "user" && owner.id === auth.userId;
  if (
    !(self
      ? rights.maySelfEnrol || rights.mayEnrolOthers
      : rights.mayEnrolOthers)
  ) {
    throw new ForbiddenError(
      self
        ? "You may not enrol a device for yourself in this organization"
        : "You may not enrol a device for this owner in this organization"
    );
  }
  // A self-enrolling admin of another organization is held to membership
  // too: a person owns devices only where they are a member.
  if (owner.type === "user") {
    const target = await db.users.findById(owner.id);
    if (
      !target ||
      !target.isActive ||
      (target.userType !== "human" && target.userType !== "guest") ||
      !(await db.organizations.isActiveMember(owner.id, organizationId))
    ) {
      throw new BadRequestError(
        "device_owner_not_member",
        "A device's owner must be an active person in its organization"
      );
    }
  }

  await withTransaction(async (tx) => {
    await db.deviceAuthorizations.lockById(request.id, tx);
    const current = await db.deviceAuthorizations.findByUserCodeHash(
      request.userCodeHash,
      tx
    );
    if (!current) throw notFound();
    assertPending(current);
    if (device) {
      // One re-enrolment wins: the device's other requests end with this one.
      await db.deviceAuthorizations.endOtherReenrolments(
        device.id,
        request.id,
        auth.userId,
        new Date(),
        tx
      );
    } else {
      await db.organizations.lockForTokenIssue(organizationId, tx);
      const held = await lockAndCountOwnerSlotTx(
        tx,
        {
          serviceId: request.serviceId,
          organizationId,
          ownerType: owner.type,
          ownerUserId: owner.type === "user" ? owner.id : null,
        },
        request.id
      );
      if (held >= ownerLimit(policy)) {
        throw new ConflictError(
          `This owner already has ${held} of this app's devices in this organization, the most allowed`,
          "device_limit_reached"
        );
      }
    }
    await db.deviceAuthorizations.updateById(
      request.id,
      {
        status: "approved",
        organizationId,
        ownerType: owner.type,
        ownerUserId: owner.type === "user" ? owner.id : null,
        decidedBy: auth.userId,
        decidedAt: new Date(),
      },
      tx
    );
    await logAuditTx(tx, {
      auth,
      organizationId,
      action: "UPDATE",
      entityType: "DeviceAuthorization",
      entityId: request.id,
      entityName: request.deviceName ?? undefined,
      changes: { status: { old: "pending", new: "approved" } },
      metadata: {
        serviceId: request.serviceId,
        owner,
        ...(device && { deviceId: device.id }),
        ipAddress: request.ipAddress,
      },
    });
  });
  res.json({ status: "approved" });
};

/** Denies the request: the device's next poll gets `access_denied`. */
export const denyDeviceApproval = async (req: Request, res: Response) => {
  refuseQuery(req);
  refuseBody(req);
  const auth = validateUser(req);
  const { request } = await pendingRequest(req);
  await withTransaction(async (tx) => {
    await db.deviceAuthorizations.lockById(request.id, tx);
    const current = await db.deviceAuthorizations.findByUserCodeHash(
      request.userCodeHash,
      tx
    );
    if (!current) throw notFound();
    assertPending(current);
    await db.deviceAuthorizations.updateById(
      request.id,
      { status: "denied", decidedBy: auth.userId, decidedAt: new Date() },
      tx
    );
    await logAuditTx(tx, {
      auth,
      action: "UPDATE",
      entityType: "DeviceAuthorization",
      entityId: request.id,
      entityName: request.deviceName ?? undefined,
      changes: { status: { old: "pending", new: "denied" } },
      metadata: { serviceId: request.serviceId, ipAddress: request.ipAddress },
    });
  });
  res.json({ status: "denied" });
};
