import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDeviceClient, DeviceClientError } from "../device.js";
import { startFakeDeviceCore } from "./support/fakeDeviceCore.js";
import type { FakeDeviceCore } from "./support/fakeDeviceCore.js";
import type { DevicePrompt, KeyStore } from "../device.js";

class MemoryStore implements KeyStore {
  state: string | null = null;
  saves = 0;
  async load() {
    return this.state;
  }
  async save(state: string) {
    this.state = state;
    this.saves++;
  }
  async clear() {
    this.state = null;
  }
}

const keysIn = (store: MemoryStore): string[] =>
  (JSON.parse(store.state!) as { keys: { kid: string }[] }).keys.map(
    (k) => k.kid
  );

describe("device client against a fake core", () => {
  let core: FakeDeviceCore;
  let store: MemoryStore;
  let sleeps: number[];
  let clock: number;
  let prompts: DevicePrompt[];

  beforeEach(async () => {
    core = startFakeDeviceCore();
    await core.ready;
    store = new MemoryStore();
    sleeps = [];
    clock = Date.now();
    prompts = [];
  });
  afterEach(() => core.close());

  const client = (onSleep?: () => void) =>
    createDeviceClient({
      issuer: core.base,
      clientId: "robots-devices",
      keyStore: store,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
        onSleep?.();
      },
      now: () => clock,
    });

  const enrolOptions = (signal?: AbortSignal) => ({
    name: "Robot",
    softwareId: "robot",
    softwareVersion: "1.2.3",
    signal,
    onPrompt: (p: DevicePrompt) => {
      prompts.push(p);
    },
  });

  it("enrols through the discovered endpoints, honouring slow_down, and persists the registration", async () => {
    const c = client();
    const device = await c.enrol(enrolOptions());
    expect(prompts).toEqual([
      {
        userCode: "ABCD-EFGH",
        verificationUri: `${core.base}/device`,
        verificationUriComplete: `${core.base}/device?user_code=ABCDEFGH`,
        expiresInSeconds: 600,
      },
    ]);
    // interval 5, then 10 after slow_down.
    expect(sleeps).toEqual([5000, 5000, 10000, 10000]);
    expect(device).toEqual({ clientId: "dev-1", deviceId: "device-1" });
    expect(await c.getDevice()).toEqual(device);
    expect(core.lastDevice.clientName).toBe("Robot");
    expect(core.lastDevice).toMatchObject({
      softwareId: "robot",
      softwareVersion: "1.2.3",
    });
    await expect(c.enrol(enrolOptions())).rejects.toMatchObject({
      code: "already_enrolled",
    });
  });

  it("gets access tokens with assertions, caches them and de-duplicates calls", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    const [a, b] = await Promise.all([c.getAccessToken(), c.getAccessToken()]);
    expect(a).toBe("at-1");
    expect(b).toBe("at-1");
    expect(await c.getAccessToken()).toBe("at-1");
    clock += 280_000;
    expect(await c.getAccessToken()).toBe("at-2");
  });

  it("retries a 503 from the token endpoint with backoff", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    sleeps.length = 0;
    const unavailable = { status: 503, error: "temporarily_unavailable" };
    core.fail("POST /o/token", unavailable, unavailable);
    expect(await c.getAccessToken()).toBe("at-1");
    expect(sleeps).toEqual([500, 1000]);
  });

  it("rejects with access_denied when the person denies the request", async () => {
    core.decide("deny");
    const error = await client()
      .enrol(enrolOptions())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeviceClientError);
    expect(error).toMatchObject({
      code: "access_denied",
      needsReenrolment: false,
      revoked: false,
    });
    expect(store.state).toBeNull();
  });

  it("stops when the code expires", async () => {
    const c = createDeviceClient({
      issuer: core.base,
      clientId: "robots-devices",
      keyStore: store,
      sleep: async () => {
        clock += 700_000;
      },
      now: () => clock,
    });
    await expect(c.enrol(enrolOptions())).rejects.toMatchObject({
      code: "expired_token",
    });
    expect(store.state).toBeNull();
  });

  it("stops polling when the signal aborts, rejecting with its reason", async () => {
    core.decide("never");
    const controller = new AbortController();
    const reason = new Error("shutting down");
    let polls = 0;
    const c = client(() => {
      if (++polls === 3) controller.abort(reason);
    });
    await expect(c.enrol(enrolOptions(controller.signal))).rejects.toBe(reason);
    expect(store.state).toBeNull();
  });

  it("rotates the key through an overlap, saving each registration token", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    const [oldKid] = keysIn(store);
    const savesBefore = store.saves;
    await c.rotateKey();
    const [newKid, ...rest] = keysIn(store);
    expect(rest).toEqual([]);
    expect(newKid).not.toBe(oldKid);
    expect(core.registered?.jwks.map((k) => k.kid)).toEqual([newKid]);
    // Staged key, GET, overlap PUT, switch, final PUT, final keys.
    expect(store.saves - savesBefore).toBeGreaterThanOrEqual(5);
    expect(await c.getAccessToken()).toMatch(/^at-/);
  });

  const refusal = { status: 400, error: "invalid_client_metadata" };

  it("keeps the current key signing when the overlap is refused", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    const [oldKid] = keysIn(store);
    core.fail("PUT /o/register/:id", refusal);
    await expect(c.rotateKey()).rejects.toMatchObject({
      code: "invalid_client_metadata",
    });
    expect(keysIn(store)[0]).toBe(oldKid);
    expect(await c.getAccessToken()).toMatch(/^at-/);
    await expect(c.rotateKey()).resolves.toBeDefined();
    expect(keysIn(store)).toHaveLength(1);
  });

  it("signs with the new key when dropping the old one is refused", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    core.fail("PUT /o/register/:id", null, refusal);
    await expect(c.rotateKey()).rejects.toMatchObject({
      code: "invalid_client_metadata",
    });
    const [newKid, oldKid] = keysIn(store);
    expect(core.registered?.jwks.map((k) => k.kid)).toEqual([newKid, oldKid]);
    expect(await c.getAccessToken()).toMatch(/^at-/);
  });

  it("falls back to another stored key when core no longer holds the first", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    core.fail("PUT /o/register/:id", null, refusal);
    await c.rotateKey().catch(() => undefined);
    const [newKid, oldKid] = keysIn(store);
    core.keepOnlyKey(oldKid);
    expect(await c.getAccessToken()).toMatch(/^at-/);
    expect(keysIn(store)).toEqual([oldKid, newKid]);
  });

  it("reports registration_token_lost when core applied a rotation step whose answer was lost", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    core.lose({ request: "PUT /o/register/:id", when: "after", skip: 1 });
    await expect(c.rotateKey()).rejects.toMatchObject({
      code: "registration_token_lost",
    });
    expect(core.registered?.jwks).toHaveLength(1);
    expect(keysIn(store)[0]).toBe(core.registered?.jwks[0].kid);
    expect(await c.getAccessToken()).toMatch(/^at-/);
  });

  it("retries a rotation step whose request never reached core", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    core.lose({ request: "PUT /o/register/:id", when: "before" });
    await expect(c.rotateKey()).resolves.toBeDefined();
    expect(keysIn(store)).toHaveLength(1);
  });

  it("retries a registration whose request never reached core", async () => {
    core.lose({ request: "POST /o/register", when: "before" });
    await expect(client().enrol(enrolOptions())).resolves.toEqual({
      clientId: "dev-1",
      deviceId: "device-1",
    });
  });

  it("reports registration_lost when core registered but its answer was lost", async () => {
    core.lose({ request: "POST /o/register", when: "after" });
    const error = await client()
      .enrol(enrolOptions())
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "registration_lost" });
    expect(store.state).toBeNull();
  });

  it("resumes a registration that core could not take, without a new prompt", async () => {
    const unavailable = { status: 503, error: "temporarily_unavailable" };
    core.fail("POST /o/register", ...Array(5).fill(unavailable));
    const c = client();
    await expect(c.enrol(enrolOptions())).rejects.toMatchObject({
      code: "temporarily_unavailable",
    });
    expect(await c.getDevice()).toBeNull();
    await expect(c.enrol(enrolOptions())).resolves.toMatchObject({
      clientId: "dev-1",
    });
    expect(prompts).toHaveLength(1);
  });

  it("flags a revoked device and leaves the key store alone", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    const before = store.state;
    core.revoke();
    const error = await c.getAccessToken().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeviceClientError);
    expect(error).toMatchObject({
      code: "unauthorized_client",
      revoked: true,
      needsReenrolment: false,
    });
    expect(store.state).toBe(before);
    await expect(c.ensureEnrolled(enrolOptions())).rejects.toMatchObject({
      revoked: true,
    });
  });

  it.each([
    ["tereo_device_status", false],
    ["invalid_client", true],
  ])(
    "flags a device sent back to enrolment (by %s), and ensureEnrolled re-enrols it",
    async (_, dropKeys) => {
      const c = client();
      const first = await c.enrol(enrolOptions());
      core.requireReenrolment(dropKeys);
      await expect(c.getAccessToken()).rejects.toMatchObject({
        needsReenrolment: true,
        revoked: false,
      });
      const { name: _name, ...withoutName } = enrolOptions();
      const again = await c.ensureEnrolled({ ...withoutName, name: "Ignored" });
      expect(core.lastDevice.deviceId).toBe(first.deviceId);
      expect(again.deviceId).toBe(first.deviceId);
      expect(await c.getAccessToken()).toMatch(/^at-/);
    }
  );

  it("re-enrols with the stored name and a new key", async () => {
    const c = client();
    const first = await c.enrol(enrolOptions());
    const [oldKid] = keysIn(store);
    await c.reenrol({ onPrompt: () => undefined, algorithm: "ES384" });
    expect(core.lastDevice.deviceId).toBe(first.deviceId);
    expect(core.lastDevice.clientName).toBe("Robot");
    expect(keysIn(store)[0]).not.toBe(oldKid);
    expect(core.registered?.jwks[0].alg).toBe("ES384");
  });

  it("unenrols with a DELETE, clears the store, and gets no more tokens", async () => {
    const c = client();
    await c.enrol(enrolOptions());
    await c.unenrol();
    expect(core.registered).toBeUndefined();
    expect(store.state).toBeNull();
    await expect(c.getAccessToken()).rejects.toMatchObject({
      code: "not_enrolled",
    });
  });

  it("refuses a discovery document that names another issuer", async () => {
    const c = createDeviceClient({
      issuer: `${core.base}/elsewhere`,
      clientId: "robots-devices",
      keyStore: store,
      sleep: async () => undefined,
    });
    await expect(c.enrol(enrolOptions())).rejects.toMatchObject({
      code: "invalid_discovery",
    });
  });
});
