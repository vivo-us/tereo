import { createDeviceClient, DeviceClientError } from "@tereo-io/sdk/device";
import { TEST_PASSWORD } from "../../fixtures/coreApi.js";
import type { CoreApi } from "../../fixtures/coreApi.js";
import { expect, test } from "../../fixtures/index.js";
import { signedInPage } from "../../utils/signIn.js";
import type { Browser } from "@playwright/test";
import { e2e } from "../../config.js";
import type {
  DeviceClient,
  EnrolOptions,
  KeyStore,
} from "@tereo-io/sdk/device";

/** Keeps the device's credentials in memory, as a test needs nothing more. */
class MemoryKeyStore implements KeyStore {
  constructor(public state: string | null = null) {}
  async load() {
    return this.state;
  }
  async save(state: string) {
    this.state = state;
  }
  async clear() {
    this.state = null;
  }
}

const PROMPT_TIMEOUT_MS = 15_000;

const decodeClaims = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf-8"));

const deviceClient = (keyStore: KeyStore) =>
  createDeviceClient({
    issuer: e2e.baseURL,
    clientId: "e2e-agent-devices",
    keyStore,
  });

/**
 * Starts `enrol()` and resolves with the verification link it prompts with,
 * failing clearly if it settles first or never prompts.
 */
function startEnrolment(
  device: DeviceClient,
  options: Omit<EnrolOptions, "onPrompt">
) {
  let prompted!: (url: string) => void;
  const prompt = new Promise<string>((resolve) => (prompted = resolve));
  const enrolled = device.enrol({
    ...options,
    // Polling stops with the test rather than running on after a failure.
    signal: AbortSignal.timeout(60_000),
    onPrompt: ({ verificationUriComplete }) =>
      prompted(verificationUriComplete),
  });
  // Awaited later; this only keeps an early failure from going unhandled.
  enrolled.catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const link = Promise.race([
    prompt,
    enrolled.then(() => {
      throw new Error("enrol() finished without prompting");
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`no prompt within ${PROMPT_TIMEOUT_MS} ms`)),
        PROMPT_TIMEOUT_MS
      );
    }),
  ]).finally(() => clearTimeout(timer));
  return { link, enrolled };
}

/** A person of their own, signed in, in an organization of their own. */
async function memberOfNewOrganization(
  api: CoreApi,
  browser: Browser,
  uid: (prefix: string) => string
) {
  const org = await api.createOrganization(uid("Devices"));
  const user = await api.createUser({
    email: `${uid("device-owner")}@e2e.test`,
  });
  await api.addOrganizationMember(org.id, user.id, "member");
  const page = await signedInPage(browser, user.email, TEST_PASSWORD);
  return { org, user, page };
}

test("a device enrolls itself, a person approves it at /device, and it gets tokens until it unenrolls", async ({
  browser,
  api,
  uid,
}) => {
  const { org, user, page } = await memberOfNewOrganization(api, browser, uid);
  const keyStore = new MemoryKeyStore();
  const device = deviceClient(keyStore);

  const { link, enrolled } = startEnrolment(device, {
    name: uid("agent"),
    description: "e2e runner",
  });

  // The verification link carries the code; approving still takes a click.
  await page.goto(await link);
  await expect(page.getByText("e2e runner")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Organization" })
    .selectOption({ label: org.name });
  await page.getByRole("radio", { name: "Me", exact: true }).check();
  await page.getByRole("button", { name: "Approve for E2E agent" }).click();
  await expect(page.getByText(/^Approved\./)).toBeVisible();
  await expect(page).not.toHaveURL(/user_code=/);

  await enrolled;
  const token = await device.getAccessToken();
  expect(decodeClaims(token)).toMatchObject({
    org_id: org.id,
    tereo_device: {
      service: "e2e-agent",
      owner: { type: "user", id: user.id },
    },
  });

  // A copy of the credentials outlives the unenrollment, as a stolen one would.
  const copy = deviceClient(new MemoryKeyStore(keyStore.state));
  await device.unenrol();
  expect(keyStore.state).toBeNull();
  const refused = await copy.getAccessToken().catch((e: unknown) => e);
  expect(refused).toBeInstanceOf(DeviceClientError);
  expect(["unauthorized_client", "invalid_client"]).toContain(
    (refused as DeviceClientError).code
  );
});

test("a person denies a device at /device and its enrollment fails with access_denied", async ({
  browser,
  api,
  uid,
}) => {
  const { page } = await memberOfNewOrganization(api, browser, uid);
  const keyStore = new MemoryKeyStore();
  const { link, enrolled } = startEnrolment(deviceClient(keyStore), {
    name: uid("denied-agent"),
    description: "e2e runner to deny",
  });

  await page.goto(await link);
  await expect(page.getByText("e2e runner to deny")).toBeVisible();
  await page.getByRole("button", { name: "Deny" }).click();
  await expect(page.getByText(/^Denied\./)).toBeVisible();

  const error = await enrolled.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(DeviceClientError);
  expect(error).toMatchObject({ code: "access_denied" });
  expect(keyStore.state).toBeNull();
});
