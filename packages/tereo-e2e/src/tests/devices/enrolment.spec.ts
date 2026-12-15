import { adminAccessToken, expect, test } from "../../fixtures/index.js";
import { createDeviceClient } from "@tereo-io/sdk/device";
import type { DeviceState, KeyStore } from "@tereo-io/sdk/device";
import { e2e } from "../../config.js";

/** Keeps the device's credentials in memory, as a test needs nothing more. */
class MemoryKeyStore implements KeyStore {
  state: DeviceState | null = null;
  async load() {
    return this.state;
  }
  async save(state: DeviceState) {
    this.state = state;
  }
  async clear() {
    this.state = null;
  }
}

const decodeClaims = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf-8"));

test("a device enrols itself, a person approves it at /device, and it gets tokens", async ({
  page,
  request,
  api,
  uid,
}) => {
  const org = await api.createOrganization(uid("Devices"));
  const me = await request.get("/v1/account/me", {
    headers: { Authorization: `Bearer ${adminAccessToken()}` },
  });
  expect(me.ok()).toBe(true);
  const adminId = ((await me.json()) as { id: string }).id;
  await api.addOrganizationMember(org.id, adminId, "member");

  const keyStore = new MemoryKeyStore();
  const device = createDeviceClient({
    issuer: e2e.baseURL,
    clientId: "e2e-agent-devices",
    keyStore,
  });

  let prompted: (url: string) => void;
  const prompt = new Promise<string>((resolve) => (prompted = resolve));
  const enrolled = device.enrol({
    name: uid("agent"),
    description: "e2e runner",
    onPrompt: ({ verificationUriComplete }) =>
      prompted(verificationUriComplete),
  });

  // The verification link carries the code; approving still takes a click.
  await page.goto(await prompt);
  await expect(page.getByText("e2e runner")).toBeVisible();
  const organization = page.getByRole("combobox", { name: "Organization" });
  if (await organization.isVisible()) {
    await organization.click();
    await page.getByRole("option", { name: org.name }).click();
  }
  await page.getByRole("radio", { name: "Me" }).check();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/^Approved\./)).toBeVisible();

  await enrolled;
  const token = await device.getAccessToken();
  expect(decodeClaims(token)).toMatchObject({
    org_id: org.id,
    tereo_device: { service: "e2e-agent", owner: { type: "user", id: adminId } },
  });

  await device.unenrol();
  expect(keyStore.state).toBeNull();
});
