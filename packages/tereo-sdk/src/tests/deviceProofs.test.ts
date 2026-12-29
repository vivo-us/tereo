import { generateDeviceKey, jwkThumbprint } from "../utils/device/jwk.js";
import { registrationJwk } from "../utils/device/jwk.js";
import { checkJwt } from "./support/fakeDeviceCore.js";
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  createClientAssertion,
  createDpopProof,
} from "../utils/device/proofs.js";

describe("jwkThumbprint", () => {
  it("is the SHA-256 of the required members in order (RFC 7638)", () => {
    const key = generateDeviceKey("ES256");
    const { crv, kty, x, y } = key.privateJwk;
    const expected = createHash("sha256")
      .update(JSON.stringify({ crv, kty, x, y }))
      .digest("base64url");
    expect(jwkThumbprint(key.privateJwk)).toBe(expected);
    expect(key.kid).toBe(expected);
  });

  it("registers a public key tagged with its thumbprint", () => {
    const key = generateDeviceKey("ES256");
    expect(registrationJwk(key)).toMatchObject({
      kid: key.kid,
      alg: "ES256",
      use: "sig",
    });
    expect(registrationJwk(key)).not.toHaveProperty("d");
  });
});

describe("createDpopProof", () => {
  it("carries typ, the public jwk, htm, htu without the query, iat, jti and ath", () => {
    const key = generateDeviceKey("ES384");
    const proof = createDpopProof({
      key,
      method: "post",
      url: "https://core.test/oauth/register?x=1#f",
      accessToken: "tok",
      nonce: "n",
      now: 1000,
    });
    const { ok, header, claims } = checkJwt(proof, key.privateJwk);
    expect(ok).toBe(true);
    expect(header.typ).toBe("dpop+jwt");
    expect(header.alg).toBe("ES384");
    expect(header.jwk).not.toHaveProperty("d");
    expect(claims).toMatchObject({
      htm: "POST",
      htu: "https://core.test/oauth/register",
      iat: 1000,
      nonce: "n",
      ath: createHash("sha256").update("tok").digest("base64url"),
    });
    expect(typeof claims.jti).toBe("string");
  });

  it("leaves ath out without a token and uses a fresh jti each time", () => {
    const key = generateDeviceKey("ES256");
    const a = createDpopProof({ key, method: "GET", url: "https://c/x" });
    const b = createDpopProof({ key, method: "GET", url: "https://c/x" });
    expect(checkJwt(a, key.privateJwk).claims).not.toHaveProperty("ath");
    expect(checkJwt(a, key.privateJwk).claims.jti).not.toBe(
      checkJwt(b, key.privateJwk).claims.jti
    );
  });

  it("signs ES512 with a signature core can verify", () => {
    const key = generateDeviceKey("ES512");
    const proof = createDpopProof({ key, method: "GET", url: "https://c/x" });
    expect(checkJwt(proof, key.privateJwk).ok).toBe(true);
  });
});

describe("createClientAssertion", () => {
  it("sets iss, sub, aud, a short exp, jti and the thumbprint kid", () => {
    const key = generateDeviceKey("ES256");
    const jwt = createClientAssertion({
      key,
      clientId: "dev-1",
      audience: "https://core.test/oauth/token",
      now: 5000,
      ttlSeconds: 9999,
    });
    const { ok, header, claims } = checkJwt(jwt, key.privateJwk);
    expect(ok).toBe(true);
    expect(header.kid).toBe(key.kid);
    expect(claims).toMatchObject({
      iss: "dev-1",
      sub: "dev-1",
      aud: "https://core.test/oauth/token",
      iat: 5000,
      exp: 5300,
    });
    expect(typeof claims.jti).toBe("string");
  });
});
