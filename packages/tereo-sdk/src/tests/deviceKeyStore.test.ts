import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DeviceClientError, FileKeyStore } from "../device.js";
import { createDeviceClient } from "../device.js";
import { tmpdir } from "node:os";
import path from "node:path";

describe("FileKeyStore", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "device-store-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("round-trips state in a file only its owner can read, leaving no temporary file", async () => {
    const file = path.join(dir, "nested", "device.json");
    const store = new FileKeyStore(file);
    expect(await store.load()).toBeNull();
    await store.save("first");
    await store.save("second");
    expect(await store.load()).toBe("second");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readdir(path.dirname(file))).toEqual(["device.json"]);
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it("removes its temporary file and throws when the save fails", async () => {
    const file = path.join(dir, "device.json");
    await mkdir(file);
    await writeFile(path.join(file, "occupied"), "x");
    await expect(new FileKeyStore(file).save("state")).rejects.toThrow();
    expect(await readdir(dir)).toEqual(["device.json"]);
  });

  it.each([
    ["not JSON", "{oops"],
    ["an unknown format", JSON.stringify({ v: 9, keys: [] })],
    ["no keys", JSON.stringify({ v: 1, keys: [], registration: {} })],
    [
      "a key without its private half",
      JSON.stringify({
        v: 1,
        keys: [{ kid: "k", alg: "ES256", privateJwk: { kty: "EC" } }],
        registration: {
          clientId: "c",
          deviceId: "d",
          registrationAccessToken: "r",
          registrationClientUri: "u",
        },
      }),
    ],
  ])("refuses a file holding %s with invalid_state", async (_, content) => {
    const file = path.join(dir, "device.json");
    await writeFile(file, content);
    const client = createDeviceClient({
      issuer: "https://core.test",
      clientId: "robots-devices",
      keyStore: new FileKeyStore(file),
    });
    const error = await client.getDevice().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeviceClientError);
    expect(error).toMatchObject({ code: "invalid_state" });
  });
});
