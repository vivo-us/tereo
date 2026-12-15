import type { DeviceAuthorizationRow } from "../../../../../utils/db/deviceAuthorizations.js";
import { ApproveDeviceSchema, DeviceApprovalParamsSchema } from "./schemas.js";
import { enrolmentRights } from "../../../../../utils/devices/access.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import { validateUser } from "../../../../../middleware/auth.js";
import { logAuditTx } from "../../../../../utils/outbox.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import env from "../../../../../env.js";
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
  formatUserCode,
  hashCode,
  normalizeUserCode,
} from "../../../../../utils/devices/codes.js";
import {
  refuseBody,
  refuseQuery,
  validateBody,
  validateParams,
} from "../../../../../utils/validateReq.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../../../utils/errors.js";

const notFound = () =>
  new NotFoundError("No pending device request has this code");

/**
 * The pending request the URL's user code names. A wrong code counts against
 * the caller and their address (RFC 8628 section 5.1); past the limit every
 * lookup is refused with 429.
 */
const pendingRequest = async (
  req: Request
): Promise<{ request: DeviceAuthorizationRow; policy: DevicePolicy }> => {
  const auth = validateUser(req);
  if (auth.userType === "device") {
    throw new ForbiddenError("A device cannot approve devices");
  }
  const { userCode } = validateParams(DeviceApprovalParamsSchema, req);
  await deviceUserCodeUser.assertUnderLimit(req, auth.userId);
  await deviceUserCodeIp.assertUnderLimit(req);
  const code = normalizeUserCode(userCode);
  const request = code
    ? await db.deviceAuthorizations.findByUserCodeHash(hashCode(code))
    : null;
  const policy = request
    ? parseDevicePolicy(request.service.devicePolicy)
    : null;
  if (
    !request ||
    !policy ||
    request.status !== "pending" ||
    request.expiresAt <= new Date()
  ) {
    await deviceUserCodeUser.recordFailure(req, auth.userId);
    await deviceUserCodeIp.recordFailure(req);
    throw notFound();
  }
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

/** What the approval page shows: the request, as the device reported it. */
export const getDeviceApproval = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const { request, policy } = await pendingRequest(req);
  const device = await reenrolledDevice(request);

  const candidates = device
    ? [device.organization]
    : (await db.organizations.getUserOrganizations(auth.userId)).filter(
        (o) => o.isActive
      );
  const organizations = [];
  for (const org of candidates) {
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
    ipAddress: request.ipAddress,
    location: null,
    requestedAt: request.createdAt.toISOString(),
    expiresAt: request.expiresAt.toISOString(),
    ownerTypes: policy.ownerTypes,
    reenrolment: device ? formatDevice(device) : null,
    organizations,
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
  if (owner.type === "user" && !self) {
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
    if (
      !current ||
      current.status !== "pending" ||
      current.expiresAt <= new Date()
    ) {
      throw notFound();
    }
    if (!device) {
      await db.organizations.lockForTokenIssue(organizationId, tx);
      const held = await db.devices.countLiveForOwner(
        {
          serviceId: request.serviceId,
          organizationId,
          ownerType: owner.type,
          ownerUserId: owner.type === "user" ? owner.id : null,
        },
        tx
      );
      const max = Math.min(policy.maxPerOwner, env.DEVICE_MAX_PER_OWNER);
      if (held >= max) {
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
    if (!current || current.status !== "pending") throw notFound();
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
