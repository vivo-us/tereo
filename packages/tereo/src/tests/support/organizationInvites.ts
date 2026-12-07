import type { OrganizationInviteStatus } from "../../../prisma/generated/client/index.js";
import { prisma } from "../../utils/db/prisma.js";
import {
  hashInviteToken,
  newInviteToken,
} from "../../utils/organizationInvites.js";

/** Inserts an invite row directly, so a test knows its token without email. */
export const insertInvite = async (over: {
  organizationId: string;
  email: string;
  invitedBy: string;
  role?: "owner" | "admin" | "member";
  emailed?: boolean;
  status?: OrganizationInviteStatus;
  expiresAt?: Date;
}) => {
  const token = newInviteToken();
  const invite = await prisma.organizationInvite.create({
    data: {
      organizationId: over.organizationId,
      email: over.email.toLowerCase(),
      role: over.role ?? "member",
      emailed: over.emailed ?? false,
      invitedBy: over.invitedBy,
      tokenHash: hashInviteToken(token),
      status: over.status ?? "pending",
      expiresAt: over.expiresAt ?? new Date(Date.now() + 86_400_000),
      ...(over.status && over.status !== "pending"
        ? { respondedAt: new Date() }
        : {}),
    },
  });
  return { invite, token };
};
