// @module-tag unit
// @module-tag auth
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "../../../utils/errors.js";
import { spendJti } from "../../../utils/devices/replay.js";
import type { Request } from "express";
import { createHash } from "crypto";
import {
  accessTokenHash,
  dpopToken,
  expectedHtu,
  verifyDpopProof,
} from "../../../utils/devices/dpop.js";
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  type CryptoKey,
  type JWK,
} from "jose";

vi.mock("../../../utils/devices/replay.js", () => ({ spendJti: vi.fn() }));

const PATH = "/oauth/token";
const HTU = `http://localhost:4001${PATH}`;
const TOKEN = "access-token-value";

type Key = { privateKey: CryptoKey; jwk: JWK };

const newKey = async (alg = "ES256"): Promise<Key> => {
  const { privateKey, publicKey } = await generateKeyPair(alg, {
    extractable: true,
  });
  return { privateKey, jwk: await exportJWK(publicKey) };
};

const now = () => Math.floor(Date.now() / 1000);

interface ProofOptions {
  alg?: string;
  typ?: string;
  /** The key that signs; the header's jwk stays `jwk` unless overridden. */
  signer?: Key;
  jwk?: JWK;
  claims?: Record<string, unknown>;
  /** Claim names to leave out. */
  omit?: string[];
}

const proof = async (key: Key, options: ProofOptions = {}) => {
  const claims: Record<string, unknown> = {
    jti: crypto.randomUUID(),
    htm: "POST",
    htu: HTU,
    iat: now(),
    ...options.claims,
  };
  for (const name of options.omit ?? []) delete claims[name];
  return new SignJWT(claims)
    .setProtectedHeader({
      typ: options.typ ?? "dpop+jwt",
      alg: options.alg ?? "ES256",
      jwk: options.jwk ?? key.jwk,
    })
    .sign((options.signer ?? key).privateKey);
};

/** A proof whose header is checked before its signature, so the signature is junk. */
const unsigned = (header: object) => {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part(header)}.${part({ jti: "x", htm: "POST", htu: HTU, iat: now() })}.c2ln`;
};

const request = (dpop?: string, method = "POST", originalUrl = PATH) =>
  ({ method, originalUrl, headers: { dpop } }) as unknown as Request;

const rejection = async (
  promise: Promise<unknown>
): Promise<{ statusCode: number; code: string; message: string }> => {
  try {
    await promise;
  } catch (err) {
    return err as never;
  }
  throw new Error("expected the proof to be refused");
};

let key: Key;
let other: Key;

beforeAll(async () => {
  key = await newKey();
  other = await newKey();
});

beforeEach(() => {
  vi.mocked(spendJti).mockReset().mockResolvedValue(true);
});

describe("verifyDpopProof", () => {
  it("accepts a valid proof and returns the key's thumbprint", async () => {
    const result = await verifyDpopProof(request(await proof(key)));
    expect(result).toEqual({ jkt: await calculateJwkThumbprint(key.jwk) });
    expect(spendJti).toHaveBeenCalledWith(
      "dpop",
      result.jkt,
      expect.any(String),
      120
    );
  });

  it("accepts the other allowed curves", async () => {
    const p384 = await newKey("ES384");
    await expect(
      verifyDpopProof(request(await proof(p384, { alg: "ES384" })))
    ).resolves.toEqual({ jkt: await calculateJwkThumbprint(p384.jwk) });
  });

  it("accepts a proof for the request's path when its query or trailing slash differ", async () => {
    // htu is compared by origin and path; the query and a trailing slash do not count.
    const withQuery = await proof(key, {
      claims: { htu: `${HTU}?a=1#frag` },
    });
    await expect(
      verifyDpopProof(request(withQuery, "POST", `${PATH}?other=2`))
    ).resolves.toBeDefined();
    const slash = await proof(key, { claims: { htu: `${HTU}/` } });
    await expect(verifyDpopProof(request(slash))).resolves.toBeDefined();
  });

  const refused: [
    name: string,
    build: () => Promise<string | undefined>,
    description: string,
    options?: { accessToken?: string },
  ][] = [
    [
      "a wrong htm",
      () => proof(key, { claims: { htm: "GET" } }),
      "The DPoP proof's htm does not match",
    ],
    [
      "an htu on another host",
      () => proof(key, { claims: { htu: `http://evil.example${PATH}` } }),
      "The DPoP proof's htu does not match this endpoint",
    ],
    [
      "an htu on another port",
      () => proof(key, { claims: { htu: `http://localhost:4002${PATH}` } }),
      "The DPoP proof's htu does not match this endpoint",
    ],
    [
      "an htu on another path",
      () => proof(key, { claims: { htu: `http://localhost:4001/v1/files` } }),
      "The DPoP proof's htu does not match this endpoint",
    ],
    [
      "an htu that is not a URL",
      () => proof(key, { claims: { htu: "not a url" } }),
      "The DPoP proof's htu does not match this endpoint",
    ],
    [
      "an iat more than 60 seconds old",
      () => proof(key, { claims: { iat: now() - 61 } }),
      "The DPoP proof's iat is not current",
    ],
    [
      "an iat more than 60 seconds ahead",
      () => proof(key, { claims: { iat: now() + 61 } }),
      "The DPoP proof's iat is not current",
    ],
    [
      "a missing iat",
      () => proof(key, { omit: ["iat"] }),
      "The DPoP proof's iat is not current",
    ],
    [
      "typ JWT",
      () => proof(key, { typ: "JWT" }),
      "The DPoP proof's typ must be dpop+jwt",
    ],
    [
      "alg ES256K",
      async () => unsigned({ typ: "dpop+jwt", alg: "ES256K", jwk: key.jwk }),
      "The DPoP proof's alg must be one of ES256, ES384, ES512",
    ],
    [
      "alg RS256",
      async () => {
        const { privateKey, publicKey } = await generateKeyPair("RS256", {
          extractable: true,
        });
        return proof(
          { privateKey, jwk: await exportJWK(publicKey) },
          { alg: "RS256" }
        );
      },
      "The DPoP proof's alg must be one of ES256, ES384, ES512",
    ],
    [
      "alg HS256",
      () =>
        new SignJWT({ jti: "x", htm: "POST", htu: HTU, iat: now() })
          .setProtectedHeader({ typ: "dpop+jwt", alg: "HS256", jwk: key.jwk })
          .sign(new TextEncoder().encode("a-shared-secret-of-enough-length!!")),
      "The DPoP proof's alg must be one of ES256, ES384, ES512",
    ],
    [
      "alg none",
      async () => unsigned({ typ: "dpop+jwt", alg: "none", jwk: key.jwk }),
      "The DPoP proof's alg must be one of ES256, ES384, ES512",
    ],
    [
      "an alg that does not match the jwk's curve",
      async () => unsigned({ typ: "dpop+jwt", alg: "ES384", jwk: key.jwk }),
      "The DPoP proof needs the public EC key for its alg in jwk",
    ],
    [
      "a jwk with its private key",
      async () => {
        const { privateKey } = await generateKeyPair("ES256", {
          extractable: true,
        });
        const withD = await exportJWK(privateKey);
        return proof({ privateKey, jwk: withD }, { jwk: withD });
      },
      "The DPoP proof needs the public EC key for its alg in jwk",
    ],
    [
      "a missing jwk",
      async () =>
        new SignJWT({ jti: "x", htm: "POST", htu: HTU, iat: now() })
          .setProtectedHeader({ typ: "dpop+jwt", alg: "ES256" })
          .sign(key.privateKey),
      "The DPoP proof needs the public EC key for its alg in jwk",
    ],
    [
      "a signature from another key than the header's jwk",
      () => proof(key, { signer: other }),
      "The DPoP proof's signature does not verify",
    ],
    [
      "a missing jti",
      () => proof(key, { omit: ["jti"] }),
      "The DPoP proof needs a jti",
    ],
    [
      "an empty jti",
      () => proof(key, { claims: { jti: "" } }),
      "The DPoP proof needs a jti",
    ],
    [
      "a jti over 256 characters",
      () => proof(key, { claims: { jti: "a".repeat(257) } }),
      "The DPoP proof needs a jti",
    ],
    [
      "a wrong ath",
      () => proof(key, { claims: { ath: accessTokenHash("another-token") } }),
      "The DPoP proof's ath does not match the token",
      { accessToken: TOKEN },
    ],
    [
      "a missing ath when an access token is presented",
      () => proof(key),
      "The DPoP proof's ath does not match the token",
      { accessToken: TOKEN },
    ],
    [
      "a header that is not a JWT",
      async () => "not-a-jwt",
      "The DPoP proof is not a JWT",
    ],
    [
      "two proofs in one header",
      async () => `${await proof(key)}, ${await proof(key)}`,
      "Send exactly one DPoP proof",
    ],
    [
      "a proof over 4096 characters",
      async () => "a".repeat(4097),
      "Send exactly one DPoP proof",
    ],
    ["no DPoP header", async () => undefined, "A DPoP proof is required"],
    ["an empty DPoP header", async () => "", "A DPoP proof is required"],
  ];

  describe.each([
    [400, undefined],
    [401, 401 as const],
  ])("refusing with status %i", (statusCode, status) => {
    it.each(refused)("%s", async (_name, build, description, options) => {
      const error = await rejection(
        verifyDpopProof(request(await build()), { ...options, status })
      );
      expect(error.code).toBe("invalid_dpop_proof");
      expect(error.statusCode).toBe(statusCode);
      expect(error.message).toBe(description);
      expect(spendJti).not.toHaveBeenCalled();
    });
  });

  it("accepts a proof bound to the presented access token", async () => {
    const bound = await proof(key, {
      claims: {
        ath: createHash("sha256").update(TOKEN).digest("base64url"),
      },
    });
    await expect(
      verifyDpopProof(request(bound), { accessToken: TOKEN, status: 401 })
    ).resolves.toBeDefined();
  });

  it("ignores ath when no access token is presented", async () => {
    await expect(
      verifyDpopProof(
        request(await proof(key, { claims: { ath: "anything" } }))
      )
    ).resolves.toBeDefined();
  });

  it("refuses a replayed jti", async () => {
    vi.mocked(spendJti).mockResolvedValue(false);
    const error = await rejection(verifyDpopProof(request(await proof(key))));
    expect(error).toMatchObject({
      code: "invalid_dpop_proof",
      statusCode: 400,
      message: "The DPoP proof was used before",
    });
    const unauthorized = await rejection(
      verifyDpopProof(request(await proof(key)), { status: 401 })
    );
    expect(unauthorized.statusCode).toBe(401);
  });

  it("propagates the 503 when the replay cache is unavailable", async () => {
    vi.mocked(spendJti).mockRejectedValue(
      new ServiceUnavailableError("The service is temporarily unavailable.", 5)
    );
    const error = await rejection(verifyDpopProof(request(await proof(key))));
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({
      statusCode: 503,
      code: "temporarily_unavailable",
    });
  });
});

describe("expectedHtu", () => {
  it.each([
    ["/oauth/token", "http://localhost:4001/oauth/token"],
    ["/oauth/token?a=1", "http://localhost:4001/oauth/token"],
    ["/oauth/token/?a=1#x", "http://localhost:4001/oauth/token"],
    ["/v1/files/", "http://localhost:4001/v1/files"],
  ])("%s", (originalUrl, expected) => {
    expect(expectedHtu(request(undefined, "GET", originalUrl))).toBe(expected);
  });
});

describe("accessTokenHash", () => {
  it("is the base64url SHA-256 of the token", () => {
    expect(accessTokenHash("abc")).toBe(
      createHash("sha256").update("abc").digest("base64url")
    );
  });
});

describe("dpopToken", () => {
  it.each([
    ["DPoP abc", "abc"],
    ["dpop abc", "abc"],
    ["DPOP abc", "abc"],
    ["DPoP    abc", "abc"],
    ["DPoP abc   ", "abc"],
    ["Bearer abc", null],
    ["DPoP", null],
    ["DPoP ", null],
    ["DPoP a b", null],
    ["DPoPabc", null],
    [" DPoP abc", null],
    ["", null],
    [undefined, null],
  ])("%j gives %j", (header, expected) => {
    expect(dpopToken(header)).toBe(expected);
  });
});
