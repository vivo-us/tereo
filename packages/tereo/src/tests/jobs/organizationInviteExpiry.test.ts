// @module-tag int
// @module-tag auth
// @module-tag job
import { processOrganizationInviteExpiryTick } from "../../jobs/organizationInviteExpiry.js";
import { generateUniqueId } from "../support/auth/crypto.js";
import { createTestUser } from "../support/auth/users.js";
import { describe, it, expect, beforeAll } from "vitest";
import { emittedEvents } from "../support/outboxLog.js";
import { prisma } from "../../utils/db/prisma.js";
import { waitFor } from "../support/webhooks.js";
import {
  hashInviteToken,
  newInviteToken,
} from "../../utils/organizationInvites.js";

const HOUR = 60 * 60 * 1000;
const at = (offsetMs: number) => new Date(Date.now() + offsetMs);

let organizationId: string;
let invitedBy: string;

beforeAll(async () => {
  const id = generateUniqueId();
  const org = await prisma.organization.create({
    data: {
      name: `Invite Org ${id}`,
      slug: `invite-org-${id}`,
      code: id.slice(0, 6).toUpperCase(),
    },
  });
  organizationId = org.id;
  invitedBy = (await createTestUser()).id;
});

const invite = (
  overrides: Partial<{
    email: string;
    status: "pending" | "accepted" | "declined" | "revoked" | "expired";
    expiresAt: Date;
    acceptedUserId: string | null;
    organizationId: string;
  }> = {}
) =>
  prisma.organizationInvite.create({
    data: {
      organizationId,
      email: `invitee-${generateUniqueId()}@test.local`,
      role: "member",
      emailed: false,
      invitedBy,
      tokenHash: hashInviteToken(newInviteToken()),
      expiresAt: at(HOUR),
      ...overrides,
    },
  });

describe("processOrganizationInviteExpiryTick", () => {
  it("expires an overdue pending invite, once, with an event and an audit entry", async () => {
    const overdue = await invite({ expiresAt: at(-HOUR) });
    const live = await invite();
    const accepted = await prisma.organizationInvite.create({
      data: {
        organizationId,
        email: `done-${generateUniqueId()}@test.local`,
        role: "member",
        emailed: false,
        invitedBy,
        tokenHash: hashInviteToken(newInviteToken()),
        expiresAt: at(-HOUR),
        status: "accepted",
        acceptedUserId: invitedBy,
        respondedAt: new Date(),
      },
    });

    await processOrganizationInviteExpiryTick();
    await processOrganizationInviteExpiryTick();

    const after = await prisma.organizationInvite.findMany({
      where: { id: { in: [overdue.id, live.id, accepted.id] } },
    });
    const status = (id: string) => after.find((i) => i.id === id)?.status;
    expect(status(overdue.id)).toBe("expired");
    expect(status(live.id)).toBe("pending");
    expect(status(accepted.id)).toBe("accepted");
    expect(after.find((i) => i.id === overdue.id)?.respondedAt).not.toBeNull();

    await waitFor(
      async () =>
        (
          await emittedEvents(
            overdue.id,
            "tereo.auth.organization.invite-expired"
          )
        ).length >= 1
    );
    const events = await emittedEvents(
      overdue.id,
      "tereo.auth.organization.invite-expired"
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      organizationId,
      entityType: "organizationInvite",
      data: {
        inviteId: overdue.id,
        organizationId,
        email: overdue.email,
        role: "member",
        invitedBy,
        status: "expired",
      },
    });

    const entries = await prisma.auditLogEntry.findMany({
      where: { entityType: "organizationInvite", entityId: overdue.id },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].organizationId).toBe(organizationId);
  });

  it("skips an overdue invite a concurrent accept holds, which then stays accepted", async () => {
    const overdue = await invite({ expiresAt: at(-HOUR) });
    let sweptWhileLocked: string | undefined;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "auth"."organization_invites"
        WHERE "id" = ${overdue.id} FOR UPDATE`;
      // The sweep runs on its own connection; the row is locked, so it skips.
      await processOrganizationInviteExpiryTick();
      sweptWhileLocked = (
        await prisma.organizationInvite.findUnique({
          where: { id: overdue.id },
        })
      )?.status;
      await tx.organizationInvite.update({
        where: { id: overdue.id },
        data: {
          status: "accepted",
          acceptedUserId: invitedBy,
          respondedAt: new Date(),
        },
      });
    });
    await processOrganizationInviteExpiryTick();

    expect(sweptWhileLocked).toBe("pending");
    const after = await prisma.organizationInvite.findUnique({
      where: { id: overdue.id },
    });
    expect(after?.status).toBe("accepted");
    expect(
      await emittedEvents(overdue.id, "tereo.auth.organization.invite-expired")
    ).toHaveLength(0);
  });
});

describe("auth.organization_invites constraints", () => {
  it("allows one pending invite per organization and address, ignoring case", async () => {
    const email = `Dup-${generateUniqueId()}@test.local`;
    await invite({ email });
    await expect(invite({ email: email.toLowerCase() })).rejects.toThrow();
  });

  it("allows another pending invite once the first is no longer pending", async () => {
    const email = `again-${generateUniqueId()}@test.local`;
    await invite({ email, status: "revoked" });
    await expect(invite({ email })).resolves.toBeTruthy();
  });

  it("refuses accepted without an accepted user, and a user without accepted", async () => {
    await expect(invite({ status: "accepted" })).rejects.toThrow();
    await expect(invite({ acceptedUserId: invitedBy })).rejects.toThrow();
    await expect(
      invite({ status: "accepted", acceptedUserId: invitedBy })
    ).resolves.toBeTruthy();
  });
});
