export type DeviceStatus = "active" | "reenrolment_required" | "revoked";

export type DeviceStatusReason = "moved" | "idle" | "admin" | "owner" | "self";

export type DeviceOwnerType = "user" | "organization";

export type DeviceOwner =
  | { type: "user"; id: string; email: string; name: string | null }
  | { type: "organization"; id: string; name: string };

/** A non-human agent enrolled to act for a user or an organization. */
export interface Device {
  id: string;
  /** The device's own account, whose roles the organization's member roles screen edits. */
  userId: string;
  clientId: string;
  service: { id: string; slug: string; name: string };
  organization: { id: string; name: string; slug: string };
  owner: DeviceOwner;
  enrolledBy: { id: string; email: string; name: string | null } | null;
  name: string;
  /** Reported by the device, not verified. */
  description: string | null;
  softwareId: string | null;
  softwareVersion: string | null;
  status: DeviceStatus;
  statusReason: DeviceStatusReason | null;
  keys: { kid: string; alg: string; thumbprint: string }[];
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = {
  active: "Active",
  reenrolment_required: "Re-enrollment required",
  revoked: "Revoked",
};

export const DEVICE_REASON_LABELS: Record<DeviceStatusReason, string> = {
  moved: "Moved to a new owner",
  idle: "Idle too long",
  admin: "By an administrator",
  owner: "By its owner",
  self: "By the device",
};

/** The device's owner as a person or organization reads it. */
export const deviceOwnerLabel = (owner: DeviceOwner): string =>
  owner.type === "user" ? owner.name || owner.email : owner.name;
