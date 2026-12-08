// @module-tag unit
// @module-tag auth
import { describe, expect, it } from "vitest";
import {
  hashInviteToken,
  inviteEmailContent,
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

describe("inviteEmailContent", () => {
  const base = {
    role: "member" as const,
    link: "https://core.test/invite?token=abc",
    expiresAt: new Date("2026-12-31T00:00:00Z"),
  };

  it("names a blank or missing inviter Someone", () => {
    for (const inviterName of [null, undefined, "", "   "]) {
      const { subject, text } = inviteEmailContent({
        ...base,
        inviterName,
        orgName: "Acme",
      });
      expect(subject).toBe("Someone invited you to join Acme");
      expect(text.startsWith("Someone invited you")).toBe(true);
    }
  });

  it("clips long names to 100 characters with an ellipsis and keeps them on one line", () => {
    const long = "x".repeat(300);
    const { subject, text } = inviteEmailContent({
      ...base,
      inviterName: `Evil\r\nBcc: a@b.c ${long}`,
      orgName: long,
    });
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject).toBe(
      `${`Evil Bcc: a@b.c ${long}`.slice(0, 99)}… invited you to join ${"x".repeat(99)}…`
    );
    expect(text.split("\n")[0]).not.toContain("\r");
  });

  it("is plain text only: markup in a name is carried as text, never as html", () => {
    const content = inviteEmailContent({
      ...base,
      inviterName: "<b>Bob</b>",
      orgName: "A & B",
    });
    expect(content).not.toHaveProperty("html");
    expect(content.text).toContain("<b>Bob</b>");
  });
});
