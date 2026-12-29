import type {
  AccessTokenClaims,
  AccessTokenErrorReason,
  AccessTokenError,
} from "../index.js";
import { createAccessTokenVerifier } from "../index.js";
import type { DeviceClientError } from "../device.js";
import { describe, expectTypeOf, it } from "vitest";
import type * as device from "../device.js";
import type {
  DeviceClient,
  DeviceErrorCode,
  DeviceInfo,
  KeyStore,
} from "../device.js";

describe("device types", () => {
  it("keeps keys and proofs out of the public entry", () => {
    expectTypeOf<keyof typeof device>().toEqualTypeOf<
      "createDeviceClient" | "DeviceClientError" | "FileKeyStore"
    >();
  });

  it("stores the device state as an opaque string", () => {
    expectTypeOf<KeyStore["load"]>().returns.resolves.toEqualTypeOf<
      string | null
    >();
    expectTypeOf<KeyStore["save"]>().parameter(0).toEqualTypeOf<string>();
    expectTypeOf<
      ReturnType<DeviceClient["getDevice"]>
    >().resolves.toEqualTypeOf<DeviceInfo | null>();
  });

  it("types the error fields", () => {
    expectTypeOf<DeviceClientError["code"]>().toEqualTypeOf<DeviceErrorCode>();
    expectTypeOf<DeviceClientError["needsReenrolment"]>().toBeBoolean();
    expectTypeOf<DeviceClientError["revoked"]>().toBeBoolean();
    expectTypeOf<
      AccessTokenError["reason"]
    >().toEqualTypeOf<AccessTokenErrorReason>();
  });

  it("requires an audience on the verifier", () => {
    expectTypeOf(createAccessTokenVerifier)
      .parameter(0)
      .toHaveProperty("audience")
      .toEqualTypeOf<string | string[]>();
    expectTypeOf(
      createAccessTokenVerifier
    ).returns.returns.resolves.toEqualTypeOf<AccessTokenClaims>();
  });
});
