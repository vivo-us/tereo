import type { Device, DeviceOwnerType } from "@/lib/types/device";

/** What `GET /v1/account/device-approvals/{userCode}` answers. */
export interface DeviceApproval {
  userCode: string;
  status: "pending";
  service: { id: string; slug: string; name: string };
  /** Both reported by the device, not verified. */
  deviceName: string | null;
  deviceDescription: string | null;
  ipAddress: string | null;
  location: string | null;
  requestedAt: string;
  expiresAt: string;
  ownerTypes: DeviceOwnerType[];
  /** Set when an existing device enrolls again: its owner and organization are fixed. */
  reenrolment: Device | null;
  organizations: ApprovalOrganization[];
  /** Other requests waiting right now to enroll the same device again. */
  otherPendingRequests: number;
  /** More organizations match than `organizations` lists: narrow them with `?search=`. */
  organizationsHasMore: boolean;
  /** Reported by the device, not verified. */
  softwareId: string | null;
  softwareVersion: string | null;
  /** What the device will be able to do in its organization. */
  roles: ApprovalRole[];
}

export interface ApprovalRole {
  name: string;
  displayName: string;
  description: string | null;
  permissions: {
    name: string;
    displayName: string | null;
    description: string | null;
  }[];
}

export interface ApprovalOrganization {
  id: string;
  name: string;
  slug: string;
  maySelfEnrol: boolean;
  mayEnrolOthers: boolean;
}

export type ApproveOwner =
  { type: "user"; userId: string } | { type: "organization" };

export interface ApproveBody {
  organizationId: string;
  owner: ApproveOwner;
}

/** Who the viewer may make the owner, in the order the page offers them. */
export type OwnerChoice = "self" | "member" | "organization";

/** The organizations the viewer may enroll a device into at all. */
export const enrollableOrganizations = (
  approval: DeviceApproval
): ApprovalOrganization[] =>
  approval.organizations.filter((o) => o.maySelfEnrol || o.mayEnrolOthers);

/** The owners the viewer may pick in one organization. */
export const ownerChoices = (
  approval: Pick<DeviceApproval, "ownerTypes">,
  organization: ApprovalOrganization | undefined
): OwnerChoice[] => {
  if (!organization) return [];
  const users = approval.ownerTypes.includes("user");
  const organizations = approval.ownerTypes.includes("organization");
  return [
    ...(users && organization.maySelfEnrol ? ["self" as const] : []),
    ...(users && organization.mayEnrolOthers ? ["member" as const] : []),
    ...(organizations && organization.mayEnrolOthers
      ? ["organization" as const]
      : []),
  ];
};

/**
 * The approve request, or null while a choice is missing. A re-enrolment
 * keeps its owner and organization, which core ignores in the body.
 */
export const approveBody = ({
  approval,
  organizationId,
  choice,
  memberId,
  selfId,
}: {
  approval: DeviceApproval;
  organizationId: string | undefined;
  choice: OwnerChoice | undefined;
  memberId: string | undefined;
  selfId: string | undefined;
}): ApproveBody | null => {
  const { reenrolment } = approval;
  if (reenrolment) {
    return {
      organizationId: reenrolment.organization.id,
      owner:
        reenrolment.owner.type === "user"
          ? { type: "user", userId: reenrolment.owner.id }
          : { type: "organization" },
    };
  }
  if (!organizationId || !choice) return null;
  if (choice === "organization") {
    return { organizationId, owner: { type: "organization" } };
  }
  const userId = choice === "self" ? selfId : memberId;
  return userId ? { organizationId, owner: { type: "user", userId } } : null;
};

/** Letters a user code may hold (RFC 8628 section 6.1: consonants, no look-alikes). */
const USER_CODE_LETTERS = /[^BCDFGHJKLMNPQRSTVWXZ]/g;
const USER_CODE_LENGTH = 8;

/**
 * A code as typed or pasted, shown the way the device shows it: upper case,
 * only the letters a code can hold, `XXXX-XXXX`.
 */
export const formatUserCodeInput = (input: string): string => {
  const letters = input
    .toUpperCase()
    .replace(USER_CODE_LETTERS, "")
    .slice(0, USER_CODE_LENGTH);
  return letters.length > 4
    ? `${letters.slice(0, 4)}-${letters.slice(4)}`
    : letters;
};

export const isCompleteUserCode = (code: string): boolean =>
  code.replace("-", "").length === USER_CODE_LENGTH;

const waitText = (seconds: number) =>
  seconds < 90
    ? `${seconds} second${seconds === 1 ? "" : "s"}`
    : `${Math.ceil(seconds / 60)} minutes`;

/** What the page says when core refuses a lookup or an answer. */
export const approvalErrorMessage = ({
  status,
  code,
  description,
  retryAfterSeconds,
}: {
  status: number | undefined;
  code: string | undefined;
  description: string | undefined;
  retryAfterSeconds?: number;
}): string => {
  if (status === 404) {
    return "No request has this code. Check the code on the device and try again.";
  }
  if (code === "already_decided") {
    return "This request was already approved or denied. Start again on the device for a new code.";
  }
  if (status === 410 || code === "expired_token") {
    return "This code has expired (codes last 10 minutes). Start again on the device for a new one.";
  }
  if (status === 429) {
    return retryAfterSeconds
      ? `Too many wrong codes. Try again in ${waitText(retryAfterSeconds)}.`
      : "Too many wrong codes. Wait a few minutes and try again.";
  }
  if (code === "device_limit_reached") {
    return "This owner already has the most devices of this app allowed. Revoke one first, or pick another owner.";
  }
  if (code === "device_not_awaiting_reenrolment") {
    return "This device no longer needs to enroll again. Nothing was changed.";
  }
  if (code === "device_owner_not_member") {
    return "The owner must be an active person in the organization.";
  }
  if (code === "device_owner_type") {
    return "This app does not allow that kind of owner for its devices.";
  }
  if (status === 403) {
    return description
      ? `You may not approve this request: ${description}`
      : "You may not approve this request for that owner.";
  }
  return description || "Something went wrong. Try again.";
};
