import { lockAndCountOwnerSlotTx, ownerLimit } from "./limits.js";
import type { DeviceChangePayload } from "@tereo-io/sdk/realtime";
import { emitTx, logAuditTx } from "../outbox.js";
import type { DeviceRow } from "../db/devices.js";
import { parseDevicePolicy } from "./policy.js";
import type { Prisma } from "../db/prisma.js";
import { ConflictError } from "../errors.js";
import { storedKeys } from "./keys.js";
import db from "../db/index.js";
import {
  disconnectTokenSocketsTx,
  notifyDeviceChangedTx,
} from "../realtime.js";

type Tx = Prisma.TransactionClient;

export interface Actor {
  userId: string;
  email: string | null;
  clientId?: string;
  ceiling?: string[];
}

export type DeviceStatusReason = "moved" | "idle" | "admin" | "owner" | "self";

export type DeviceOwner =
  { type: "user"; id: string } | { type: "organization"; id: string };

export const ownerOf = (device: {
  ownerType: "user" | "organization";
  ownerUserId: string | null;
  organizationId: string;
}): DeviceOwner =>
  device.ownerType === "user"
    ? { type: "user", id: device.ownerUserId! }
    : { type: "organization", id: device.organizationId };

/** A device in the `/v1` API's shape. */
export const formatDevice = (d: DeviceRow) => ({
  id: d.id,
  clientId: d.client.clientId,
  userId: d.userId,
  service: { id: d.service.id, slug: d.service.slug, name: d.service.name },
  organization: {
    id: d.organization.id,
    name: d.organization.name,
    slug: d.organization.slug,
  },
  owner:
    d.ownerType === "user" && d.ownerUser
      ? {
          type: "user" as const,
          id: d.ownerUser.id,
          email: d.ownerUser.email,
          name: d.ownerUser.name,
        }
      : {
          type: "organization" as const,
          id: d.organization.id,
          name: d.organization.name,
        },
  enrolledBy: d.enrolledBy
    ? {
        id: d.enrolledBy.id,
        email: d.enrolledBy.email,
        name: d.enrolledBy.name,
      }
    : null,
  name: d.name,
  description: d.description,
  softwareId: d.softwareId,
  softwareVersion: d.softwareVersion,
  status: d.status,
  statusReason: d.statusReason,
  keys: storedKeys(d.keys).map((k) => ({ kid: k.kid, alg: k.alg })),
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
});

/**
 * What a device's ETag covers: everything but `lastSeenAt`, which moves with
 * every token and is no edit.
 */
export const deviceVersion = (representation: unknown): unknown => {
  const { lastSeenAt: _lastSeenAt, ...rest } = representation as Record<
    string,
    unknown
  >;
  return rest;
};

export type DeviceEventType =
  | "tereo.auth.device.enrolled"
  | "tereo.auth.device.reenrolled"
  | "tereo.auth.device.keys-rotated"
  | "tereo.auth.device.updated"
  | "tereo.auth.device.moved"
  | "tereo.auth.device.expired"
  | "tereo.auth.device.revoked";

/** The event every device change emits, to its organization and its service. */
export const emitDeviceEventTx = async (
  tx: Tx,
  device: DeviceRow,
  eventType: DeviceEventType,
  extra: Record<string, unknown> = {}
) => {
  await emitTx(tx, {
    organizationId: device.organizationId,
    serviceId: device.serviceId,
    eventType,
    entityType: "Device",
    entityId: device.id,
    data: {
      deviceId: device.id,
      clientId: device.client.clientId,
      serviceId: device.serviceId,
      organizationId: device.organizationId,
      owner: ownerOf(device),
      status: device.status,
      ...extra,
    },
  });
  // A moved device's previous owner refreshes too: it left their list.
  const from = extra.from as { type?: string; id?: string } | undefined;
  const owners = [
    device.ownerUserId,
    from?.type === "user" ? from.id : undefined,
  ].filter((id): id is string => !!id);
  await notifyDeviceChangedTx(
    tx,
    {
      deviceId: device.id,
      organizationId: device.organizationId,
      reason: eventType.slice(
        "tereo.auth.device.".length
      ) as DeviceChangePayload["reason"],
    },
    owners
  );
};

/** 409 `device_revoked` for a device that is: revocation is final. */
export const assertNotRevoked = (device: { status: string }) => {
  if (device.status === "revoked") {
    throw new ConflictError("This device is revoked", "device_revoked");
  }
};

/**
 * Ends the device's access tokens and closes their sockets, in `tx`.
 * Returns how many were revoked.
 */
export const revokeDeviceTokensTx = async (
  tx: Tx,
  clientRowId: string
): Promise<number> => {
  const jtis = await db.accessTokens.revokeByClientId(clientRowId, tx);
  if (jtis.length > 0) await disconnectTokenSocketsTx(tx, jtis);
  return jtis.length;
};

/**
 * Revokes the device for good: its tokens, its registration access tokens
 * and its user's sign-in end; its rows stay for the audit trail. The caller
 * locked the row.
 */
export const revokeDeviceTx = async (
  tx: Tx,
  device: DeviceRow,
  reason: DeviceStatusReason,
  actor: Actor
): Promise<DeviceRow> => {
  assertNotRevoked(device);
  const revokedTokens = await revokeDeviceTokensTx(tx, device.clientId);
  const updated = await db.devices.updateById(
    device.id,
    {
      status: "revoked",
      statusReason: reason,
      registrationTokenHash: null,
      previousTokenHash: null,
      supersededTokenHash: null,
    },
    tx
  );
  await db.users.update(device.userId, { isActive: false }, tx);
  await logAuditTx(tx, {
    auth: actor,
    organizationId: device.organizationId,
    action: "UPDATE",
    entityType: "Device",
    entityId: device.id,
    entityName: device.name,
    changes: { status: { old: device.status, new: "revoked" } },
    metadata: { action: "revoked", reason, revokedAccessTokens: revokedTokens },
  });
  await emitDeviceEventTx(tx, updated, "tereo.auth.device.revoked", { reason });
  return updated;
};

/**
 * Sends the device back to enrolment: its tokens end and its keys are
 * dropped, so only a person's new approval brings it back. The caller locked
 * the row.
 */
export const requireReenrolmentTx = async (
  tx: Tx,
  device: DeviceRow,
  reason: "admin" | "idle",
  actor: Actor
): Promise<DeviceRow> => {
  assertNotRevoked(device);
  const revokedTokens = await revokeDeviceTokensTx(tx, device.clientId);
  const updated = await db.devices.updateById(
    device.id,
    {
      status: "reenrolment_required",
      statusReason: reason,
      keys: [],
      registrationTokenHash: null,
      previousTokenHash: null,
      supersededTokenHash: null,
    },
    tx
  );
  await logAuditTx(tx, {
    auth: actor,
    organizationId: device.organizationId,
    action: "UPDATE",
    entityType: "Device",
    entityId: device.id,
    entityName: device.name,
    changes: { status: { old: device.status, new: "reenrolment_required" } },
    metadata: {
      action: "reenrolment_required",
      reason,
      revokedAccessTokens: revokedTokens,
    },
  });
  // An admin's demand is a change to the device, not its end.
  await emitDeviceEventTx(
    tx,
    updated,
    reason === "idle"
      ? "tereo.auth.device.expired"
      : "tereo.auth.device.updated",
    { reason }
  );
  return updated;
};

/** Renames the device. The caller locked the row. */
export const renameDeviceTx = async (
  tx: Tx,
  device: DeviceRow,
  name: string,
  actor: Actor
): Promise<DeviceRow> => {
  assertNotRevoked(device);
  if (name === device.name) return device;
  const updated = await db.devices.updateById(device.id, { name }, tx);
  await db.users.update(device.userId, { name }, tx);
  await logAuditTx(tx, {
    auth: actor,
    organizationId: device.organizationId,
    action: "UPDATE",
    entityType: "Device",
    entityId: device.id,
    entityName: name,
    changes: { name: { old: device.name, new: name } },
  });
  await emitDeviceEventTx(tx, updated, "tereo.auth.device.updated", { name });
  return updated;
};

export interface MoveInput {
  owner: { type: "user"; userId: string } | { type: "organization" };
  history: "keep" | "purge";
  keepKey: boolean;
}

/**
 * Gives the device a new owner within its organization. Its tokens end, it
 * keeps only its service's default device roles, and, unless it moves from a
 * person to the organization with `keepKey`, it must re-enrol (one already
 * awaiting re-enrolment still does). The new owner's limit for the service
 * applies: 409 `device_limit_reached`. The caller locked the row and checked
 * the new owner.
 */
export const moveDeviceTx = async (
  tx: Tx,
  device: DeviceRow,
  input: MoveInput,
  actor: Actor
): Promise<DeviceRow> => {
  assertNotRevoked(device);
  const from = ownerOf(device);
  const to: DeviceOwner =
    input.owner.type === "user"
      ? { type: "user", id: input.owner.userId }
      : { type: "organization", id: device.organizationId };
  const keepsKey =
    input.keepKey && from.type === "user" && to.type === "organization";
  const reenrolmentRequired =
    !keepsKey || device.status === "reenrolment_required";

  const policy = parseDevicePolicy(device.service.devicePolicy);
  if (policy) {
    const held = await lockAndCountOwnerSlotTx(
      tx,
      {
        serviceId: device.serviceId,
        organizationId: device.organizationId,
        ownerType: to.type,
        ownerUserId: to.type === "user" ? to.id : null,
      },
      null
    );
    if (held >= ownerLimit(policy)) {
      throw new ConflictError(
        `The new owner already has ${held} of this app's devices in this organization, the most allowed`,
        "device_limit_reached"
      );
    }
  }

  const revokedTokens = await revokeDeviceTokensTx(tx, device.clientId);
  await db.roles.replaceAssignments(
    tx,
    device.userId,
    device.organizationId,
    policy?.defaultRoleIds ?? []
  );
  const updated = await db.devices.updateById(
    device.id,
    {
      ownerType: to.type,
      ownerUserId: to.type === "user" ? to.id : null,
      ...(!keepsKey
        ? {
            status: "reenrolment_required",
            statusReason: "moved",
            keys: [],
            registrationTokenHash: null,
            previousTokenHash: null,
            supersededTokenHash: null,
          }
        : {}),
    },
    tx
  );
  await logAuditTx(tx, {
    auth: actor,
    organizationId: device.organizationId,
    action: "UPDATE",
    entityType: "Device",
    entityId: device.id,
    entityName: device.name,
    changes: {
      owner: { old: from, new: to },
      ...(reenrolmentRequired &&
        device.status !== "reenrolment_required" && {
          status: { old: device.status, new: "reenrolment_required" },
        }),
    },
    metadata: {
      action: "moved",
      history: input.history,
      reenrolmentRequired,
      revokedAccessTokens: revokedTokens,
    },
  });
  await emitDeviceEventTx(tx, updated, "tereo.auth.device.moved", {
    from,
    to,
    history: input.history,
    reenrolmentRequired,
  });
  return updated;
};

/**
 * Revokes the access tokens of the service's devices, in `tx`: for a service
 * deactivated or no longer declaring devices, whose devices get no new ones.
 * The devices themselves stay.
 */
export const revokeServiceDeviceTokensTx = async (
  tx: Tx,
  serviceId: string
): Promise<void> => {
  const clientIds = await db.devices.listClientIdsOfService(serviceId, tx);
  for (const clientId of clientIds) await revokeDeviceTokensTx(tx, clientId);
};

/**
 * Revokes the access tokens of the devices `ownerUserId` owns (in
 * `organizationId` when given), in `tx`: they end with the owner's own
 * access. The devices themselves stay; they get tokens again once the owner
 * is active and a member again.
 */
export const revokeOwnedDeviceTokensTx = async (
  tx: Tx,
  ownerUserId: string,
  organizationId: string | null
): Promise<void> => {
  const clientIds = await db.devices.listClientIdsOwnedBy(
    ownerUserId,
    organizationId,
    tx
  );
  for (const clientId of clientIds) await revokeDeviceTokensTx(tx, clientId);
};
