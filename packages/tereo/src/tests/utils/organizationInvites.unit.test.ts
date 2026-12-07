// @module-tag unit
// @module-tag auth
import { describe, expect, it } from "vitest";
import {
  hashInviteToken,
  newInviteToken,
} from "../../utils/organizationInvites.js";

describe("invite tokens", () => {
  it("makes a 43-character base64url token, different each time", () => {
    const a = newInviteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newInviteToken()).not.toBe(a);
  });

  it("hashes to 64 hex characters, the same for the same token", () => {
    const token = newInviteToken();
    expect(hashInviteToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(token)).toBe(hashInviteToken(token));
    expect(hashInviteToken(token)).not.toBe(token);
  });
});
