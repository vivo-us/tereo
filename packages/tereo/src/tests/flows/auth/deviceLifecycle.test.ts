// @module-tag int
// @module-tag auth
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "../../../utils/transaction.js";
import { SYSTEM_USER_ID } from "../../../definitions/index.js";
import { updateServiceTx } from "../../../utils/services.js";
import { BASE_URL } from "../../support/auth/constants.js";
import { prisma } from "../../../utils/db/prisma.js";
import { fetchJson } from "../../support/http.js";
import { randomUUID } from "crypto";
import {
  ensureTestOrganization,
  getTestPrincipalToken,
} from "../../support/principals.js";
import {
  coreCall,
  deviceFlow,
  newMember,
  provisionDeviceService,
  removeDeviceServices,
  type DeviceService,
} from "../../support/devices.js";

let service: DeviceService;
let flow: ReturnType<typeof deviceFlow>;
let orgId: string;
const orgLabel = `devices-life-${randomUUID()}`;

const call = coreCall;

/** A device of a fresh owner in `label`'s organization, with its token. */
const enrolledDevice = async (label = orgLabel, id = orgId) => {
  const owner = await newMember(label);
  const enrolled = await flow.enrolWithToken(owner.token, id, {
    type: "user",
    userId: owner.userId,
  });
  return { owner, ...enrolled };
};

const expectRefused = async (
  res: { status: number; body: { error: string; error_description: string } },
  description: RegExp
) => {
  expect(res.status).toBe(400);
  expect(res.body.error).toBe("unauthorized_client");
  expect(res.body.error_description).toMatch(description);
};

/** Whether core still accepts the access token. */
const stillAccepted = async (accessToken: string) =>
  (await fetchJson("GET", `${BASE_URL}/v1/account/me`, accessToken)).status ===
  200;

beforeAll(async () => {
  service = await provisionDeviceService();
  flow = deviceFlow(service);
  orgId = await ensureTestOrganization(orgLabel);
});

afterAll(async () => {
  await removeDeviceServices([service]);
});

describe("token issue when what the device depends on ends", () => {
  it("refuses once the owner is deactivated, and ends the device's token", async () => {
    const { owner, key, registered, accessToken } = await enrolledDevice();
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.users.write", "tereo.users.read"],
    });
    const deactivated = await call(
      "PATCH",
      `/v1/admin/users/${owner.userId}`,
      admin,
      { isActive: false }
    );
    expect(deactivated.status).toBe(200);
    expect(await stillAccepted(accessToken)).toBe(false);
    await expectRefused(
      await flow.deviceToken(key, registered.client_id),
      /owner/
    );
  });

  it("refuses once the organization is deactivated and archived", async () => {
    const label = `devices-life-archived-${randomUUID()}`;
    const id = await ensureTestOrganization(label);
    const { key, registered } = await enrolledDevice(label, id);
    const admin = await getTestPrincipalToken({
      permissions: ["tereo.organizations.write", "tereo.organizations.archive"],
    });
    const deactivated = await call(
      "PATCH",
      `/v1/admin/organizations/${id}`,
      admin,
      { isActive: false }
    );
    expect(deactivated.status).toBe(200);
    await expectRefused(
      await flow.deviceToken(key, registered.client_id),
      /organization/
    );
    const archived = await call(
      "POST",
      `/v1/admin/organizations/${id}/archive`,
      admin
    );
    expect(archived.status).toBe(204);
    await expectRefused(
      await flow.deviceToken(key, registered.client_id),
      /organization|owner/
    );
  });

  it("refuses once the service is deactivated, and ends its devices' tokens", async () => {
    const own = await provisionDeviceService();
    const ownFlow = deviceFlow(own);
    try {
      const owner = await newMember(orgLabel);
      const { key, registered, accessToken } = await ownFlow.enrolWithToken(
        owner.token,
        orgId,
        { type: "user", userId: owner.userId }
      );
      const row = await prisma.service.findUniqueOrThrow({
        where: { id: own.id },
      });
      await withTransaction((tx) =>
        updateServiceTx(
          tx,
          {
            id: own.id,
            name: row.name,
            isActive: true,
            client: { id: row.clientId! },
            accountUserId: own.accountUserId,
          },
          { isActive: false },
          { userId: SYSTEM_USER_ID, email: null }
        )
      );
      expect(await stillAccepted(accessToken)).toBe(false);
      await expectRefused(
        await ownFlow.deviceToken(key, registered.client_id),
        /service/
      );
    } finally {
      await removeDeviceServices([own]);
    }
  });
});
