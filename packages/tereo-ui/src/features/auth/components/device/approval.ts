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
  /** Set when an existing device enrols again: its owner and organization are fixed. */
  reenrolment: Device | null;
  organizations: ApprovalOrganization[];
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

/** The organizations the viewer may enrol a device into at all. */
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

/** What the page says when core refuses a lookup or an answer. */
export const approvalErrorMessage = (
  status: number | undefined,
  code: string | undefined,
  description: string | undefined
): string => {
  if (status === 404) {
    return "This code is not valid, or it has expired or been used. Check the code on the device and try again.";
  }
  if (status === 429) {
    return "Too many wrong codes. Wait a few minutes and try again.";
  }
  if (status === 409 && code === "device_limit_reached") {
    return "This owner already has the most devices an owner may have. Revoke one first.";
  }
  if (status === 403) {
    return "You may not enrol a device for that owner.";
  }
  return description || "Something went wrong. Try again.";
};
