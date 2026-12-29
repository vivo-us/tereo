// @module-tag unit
// @module-tag auth
import type { DeviceKeyAlgorithm } from "../../../utils/devices/policy.js";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "../../../utils/errors.js";
import { spendJti } from "../../../utils/devices/replay.js";
import env from "../../../env.js";
import {
  assertionClientId,
  verifyClientAssertion,
} from "../../../utils/devices/clientAssertion.js";
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  type CryptoKey,
} from "jose";

vi.mock("../../../utils/devices/replay.js", () => ({ spendJti: vi.fn() }));

const CLIENT_ID = "device-client";
const TOKEN_ENDPOINT = `${env.PUBLIC_URL}/oauth/token`;

interface TestKey {
  alg: DeviceKeyAlgorithm;
  kid: string;
  privateKey: CryptoKey;
  /** As a device row stores it. */
  stored: {
    kty: "EC";
    crv: string;
    x: string;
    y: string;
    kid: string;
    alg: string;
  };
}

const newKey = async (alg: DeviceKeyAlgorithm = "ES256"): Promise<TestKey> => {
  const { privateKey, publicKey } = await generateKeyPair(alg, {
    extractable: true,
  });
  const jwk = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint(jwk);
  return {
    alg,
    kid,
    privateKey,
    stored: { kty: "EC", crv: jwk.crv!, x: jwk.x!, y: jwk.y!, kid, alg },
  };
};

const policy = (
  allowedKeyAlgorithms: string[] = ["ES256", "ES384", "ES512"]
) => ({
  clientId: CLIENT_ID,
  name: "Test devices",
  ownerTypes: ["user"],
  selfEnrol: true,
  enrolPermission: null,
  defaultRoleIds: [],
  defaultRoles: [],
  maxPerOwner: 5,
  idleExpiryDays: 30,
  accessTokenTtlSeconds: 900,
  allowedKeyAlgorithms,
});

const deviceWith = (keys: TestKey[], devicePolicy: unknown = policy()) =>
  ({
    client: { clientId: CLIENT_ID },
    keys: keys.map((k) => k.stored),
    service: { devicePolicy },
  }) as unknown as Parameters<typeof verifyClientAssertion>[1];

const now = () => Math.floor(Date.now() / 1000);

interface AssertionOptions {
  alg?: string;
  /** `null` leaves the header's kid out. */
  kid?: string | null;
  iss?: string;
  sub?: string;
  aud?: string | string[];
  exp?: number;
  jti?: string | null;
}

const assertion = (key: TestKey, options: AssertionOptions = {}) => {
  const jwt = new SignJWT(
    options.jti === null ? {} : { jti: options.jti ?? crypto.randomUUID() }
  )
    .setProtectedHeader({
      alg: options.alg ?? key.alg,
      ...(options.kid !== null && { kid: options.kid ?? key.kid }),
    })
    .setIssuer(options.iss ?? CLIENT_ID)
    .setSubject(options.sub ?? CLIENT_ID)
    .setAudience(options.aud ?? TOKEN_ENDPOINT)
    .setIssuedAt();
  if (options.exp !== undefined) jwt.setExpirationTime(options.exp);
  else jwt.setExpirationTime("2m");
  return jwt.sign(key.privateKey);
};

const rejection = async (
  promise: Promise<unknown>
): Promise<{ statusCode: number; code: string; message: string }> => {
  try {
    await promise;
  } catch (err) {
    return err as never;
  }
  throw new Error("expected the assertion to be refused");
};

let key: TestKey;
let other: TestKey;

beforeAll(async () => {
  key = await newKey();
  other = await newKey();
});

beforeEach(() => {
  vi.mocked(spendJti).mockReset().mockResolvedValue(true);
});

describe("verifyClientAssertion", () => {
  it.each([
    ["the token endpoint", TOKEN_ENDPOINT],
    ["the issuer", env.ISSUER],
    [
      "a list naming the token endpoint",
      ["https://other.example", TOKEN_ENDPOINT],
    ],
  ])("accepts an assertion whose aud is %s", async (_name, aud) => {
    await expect(
      verifyClientAssertion(await assertion(key, { aud }), deviceWith([key]))
    ).resolves.toBeUndefined();
    expect(spendJti).toHaveBeenCalledWith(
      "assertion",
      CLIENT_ID,
      expect.any(String),
      expect.any(Number)
    );
  });

  it("accepts an assertion without a kid when one registered key has its alg", async () => {
    await expect(
      verifyClientAssertion(
        await assertion(key, { kid: null }),
        deviceWith([key])
      )
    ).resolves.toBeUndefined();
  });

  it("accepts a device's second key", async () => {
    await expect(
      verifyClientAssertion(await assertion(other), deviceWith([key, other]))
    ).resolves.toBeUndefined();
  });

  it("accepts an assertion that expires exactly five minutes ahead", async () => {
    await expect(
      verifyClientAssertion(
        await assertion(key, { exp: now() + 300 }),
        deviceWith([key])
      )
    ).resolves.toBeUndefined();
  });

  const refused: [
    name: string,
    build: () => Promise<string> | string,
    device?: () => Parameters<typeof verifyClientAssertion>[1],
  ][] = [
    ["a wrong iss", () => assertion(key, { iss: "someone-else" })],
    ["a wrong sub", () => assertion(key, { sub: "someone-else" })],
    [
      "a wrong aud",
      () => assertion(key, { aud: "https://other.example/oauth/token" }),
    ],
    [
      "alg none",
      () => {
        const part = (value: object) =>
          Buffer.from(JSON.stringify(value)).toString("base64url");
        return `${part({ alg: "none", kid: key.kid })}.${part({
          iss: CLIENT_ID,
          sub: CLIENT_ID,
          aud: TOKEN_ENDPOINT,
          exp: now() + 60,
          jti: "x",
        })}.`;
      },
    ],
    [
      "HS256 signed with a shared secret",
      () =>
        new SignJWT({ jti: "x" })
          .setProtectedHeader({ alg: "HS256", kid: key.kid })
          .setIssuer(CLIENT_ID)
          .setSubject(CLIENT_ID)
          .setAudience(TOKEN_ENDPOINT)
          .setExpirationTime("2m")
          .sign(new TextEncoder().encode("a-shared-secret-of-enough-length!!")),
    ],
    ["an unknown kid", () => assertion(key, { kid: "no-such-kid" })],
    [
      "a key no longer on the device",
      () => assertion(other),
      () => deviceWith([key]),
    ],
    [
      "another key under a registered kid",
      () => assertion(other, { kid: key.kid }),
    ],
    [
      "an alg that no registered key has",
      () => {
        const part = (value: object) =>
          Buffer.from(JSON.stringify(value)).toString("base64url");
        return `${part({ alg: "ES384" })}.${part({ iss: CLIENT_ID })}.c2ln`;
      },
    ],
    ["an expired assertion", () => assertion(key, { exp: now() - 120 })],
    [
      "an expiry more than five minutes ahead",
      () => assertion(key, { exp: now() + 301 + 30 }),
    ],
    ["a missing jti", () => assertion(key, { jti: null })],
    ["an empty jti", () => assertion(key, { jti: "" })],
    [
      "a jti over 256 characters",
      () => assertion(key, { jti: "a".repeat(257) }),
    ],
    ["something that is not a JWT", () => "not-a-jwt"],
    ["a device without keys", () => assertion(key), () => deviceWith([])],
    [
      "a service without a device policy",
      () => assertion(key),
      () => deviceWith([key], null),
    ],
    [
      "a key whose alg the policy no longer allows",
      () => assertion(key),
      () => deviceWith([key], policy(["ES384"])),
    ],
  ];

  it.each(refused)(
    "refuses %s with 401 invalid_client",
    async (_n, build, device) => {
      const error = await rejection(
        verifyClientAssertion(await build(), device?.() ?? deviceWith([key]))
      );
      expect(error.code).toBe("invalid_client");
      expect(error.statusCode).toBe(401);
      expect(spendJti).not.toHaveBeenCalled();
    }
  );

  it("describes a signature that does not verify", async () => {
    const error = await rejection(
      verifyClientAssertion(
        await assertion(key, { iss: "someone-else" }),
        deviceWith([key])
      )
    );
    expect(error.message).toBe("The client assertion does not verify");
  });

  it("describes a registered key the policy no longer allows", async () => {
    const error = await rejection(
      verifyClientAssertion(
        await assertion(key),
        deviceWith([key], policy(["ES384"]))
      )
    );
    expect(error.message).toBe(
      "The client assertion is not signed by a registered key"
    );
  });

  it("refuses a replayed jti with 401 invalid_client", async () => {
    vi.mocked(spendJti).mockResolvedValue(false);
    const error = await rejection(
      verifyClientAssertion(await assertion(key), deviceWith([key]))
    );
    expect(error).toMatchObject({
      code: "invalid_client",
      statusCode: 401,
      message: "The client assertion was used before",
    });
  });

  it("propagates the 503 when the replay cache is unavailable", async () => {
    vi.mocked(spendJti).mockRejectedValue(
      new ServiceUnavailableError("The service is temporarily unavailable.", 5)
    );
    const error = await rejection(
      verifyClientAssertion(await assertion(key), deviceWith([key]))
    );
    expect(error).toMatchObject({
      statusCode: 503,
      code: "temporarily_unavailable",
    });
  });
});

describe("assertionClientId", () => {
  const unsignedJwt = (claims: object) =>
    `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.`;

  it.each([
    ["iss equal to sub", unsignedJwt({ iss: "a", sub: "a" }), "a"],
    ["iss different from sub", unsignedJwt({ iss: "a", sub: "b" }), null],
    ["no iss", unsignedJwt({ sub: "a" }), null],
    ["a numeric iss", unsignedJwt({ iss: 1, sub: 1 }), null],
    ["a string that is not a JWT", "garbage", null],
  ])("reads %s", (_name, token, expected) => {
    expect(assertionClientId(token)).toBe(expected);
  });
});
