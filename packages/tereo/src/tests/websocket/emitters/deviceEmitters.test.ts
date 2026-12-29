// @module-tag int
// @module-tag auth
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateAccessToken } from "../../../utils/tokens.js";
import { LOGIN_CLIENT } from "../../../definitions/index.js";
import { createTestUser } from "../../support/auth/users.js";
import { prisma } from "../../../utils/db/prisma.js";
import { randomUUID } from "crypto";
import {
  ensureTestMembership,
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../support/principals.js";
import {
  coreCall,
  deviceFlow,
  provisionDeviceService,
  removeDeviceServices,
  type DeviceService,
} from "../../support/devices.js";
import {
  connect,
  received,
  stillOpen,
  type TestSocket,
} from "../../support/socket.js";

const DEVICES_CHANGED = "auth:devices:changed";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
const orgLabel = `ws-devices-${randomUUID()}`;
let orgId: string;

/** A login-client token with no session: its socket hears account events. */
const accountToken = async (userId: string) => {
  const loginClient = await prisma.oAuthClient.findFirstOrThrow({
    where: { clientId: LOGIN_CLIENT.clientId },
  });
  const { token, jti, expiresAt } = generateAccessToken({
    subject: userId,
    clientId: loginClient.clientId,
    scopes: [],
    expiresIn: 600,
  });
  await prisma.accessToken.create({
    data: {
      jti,
      clientId: loginClient.id,
      userId,
      scopes: [],
      expiresAt,
    },
  });
  return token;
};

/** A person in the organization at `memberRole`, or in none, with an open socket. */
const listener = async (
  memberRole: "member" | "admin" | null,
  permissions: string[] = []
) => {
  const user = await createTestUser();
  if (memberRole) {
    await ensureTestMembership(user.id, orgLabel);
    if (memberRole !== "member") {
      await prisma.organizationMember.update({
        where: {
          organizationId_userId: { organizationId: orgId, userId: user.id },
        },
        data: { memberRole },
      });
    }
  }
  if (permissions.length) {
    await getTestPrincipalToken({ userId: user.id, permissions });
  }
  const socket = connect(await accountToken(user.id));
  expect(await socket.connected).toBeNull();
  return { user, socket };
};

const payloads = (socket: TestSocket) =>
  socket.events.filter((e) => e.name === DEVICES_CHANGED).map((e) => e.payload);

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("notifyDeviceChanged", () => {
  it("tells the owner, the organization's admins and global device readers, and no one else", async () => {
    const owner = await listener("member");
    const admin = await listener("admin");
    const reader = await listener(null, ["tereo.devices.read"]);
    const bystander = await listener("member");
    const sockets = [owner, admin, reader, bystander].map((l) => l.socket);
    try {
      const ownerToken = await getTestPrincipalToken({
        userId: owner.user.id,
        permissions: [],
      });
      const { registered } = await flow.enrolWithToken(ownerToken, orgId, {
        type: "user",
        userId: owner.user.id,
      });
      const deviceId = registered.tereo_device_id;

      for (const socket of [owner.socket, admin.socket, reader.socket]) {
        await received(socket, DEVICES_CHANGED);
      }
      const renamed = await coreCall(
        "PATCH",
        `/v1/account/devices/${deviceId}`,
        ownerToken,
        { name: "Renamed" }
      );
      expect(renamed.status).toBe(200);

      const expected = { deviceId, organizationId: orgId };
      for (const socket of [owner.socket, admin.socket, reader.socket]) {
        await expect
          .poll(() => payloads(socket), { timeout: 5000 })
          .toEqual([
            expect.objectContaining({ ...expected, reason: "enrolled" }),
            expect.objectContaining({ ...expected, reason: "updated" }),
          ]);
      }
      expect(await stillOpen(bystander.socket, 500)).toBe(true);
      expect(payloads(bystander.socket)).toEqual([]);
    } finally {
      sockets.forEach((s) => s.close());
    }
  });
});
