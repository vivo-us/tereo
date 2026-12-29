import type { DeviceApproval } from "./approval";
import { describe, expect, it } from "vitest";
import {
  approvalErrorMessage,
  approveBody,
  enrollableOrganizations,
  formatUserCodeInput,
  ownerChoices,
} from "./approval";

const org = (id: string, maySelfEnrol: boolean, mayEnrolOthers: boolean) => ({
  id,
  name: id,
  slug: id,
  maySelfEnrol,
  mayEnrolOthers,
});

const approval = (over: Partial<DeviceApproval> = {}): DeviceApproval => ({
  userCode: "ABCD-EFGH",
  status: "pending",
  service: { id: "s1", slug: "app", name: "App" },
  deviceName: "Laptop",
  deviceDescription: null,
  ipAddress: null,
  location: null,
  requestedAt: "2026-12-01T00:00:00Z",
  expiresAt: "2026-12-01T00:10:00Z",
  ownerTypes: ["user", "organization"],
  reenrolment: null,
  organizations: [
    org("a", true, false),
    org("b", false, true),
    org("c", false, false),
  ],
  organizationsHasMore: false,
  otherPendingRequests: 0,
  softwareId: null,
  softwareVersion: null,
  roles: [],
  ...over,
});

describe("enrollableOrganizations", () => {
  it("keeps the organizations the viewer may enrol into", () => {
    expect(enrollableOrganizations(approval()).map((o) => o.id)).toEqual([
      "a",
      "b",
    ]);
  });
});

describe("ownerChoices", () => {
  it("offers only what the viewer's powers and the app's owner types allow", () => {
    const a = approval();
    expect(ownerChoices(a, a.organizations[0])).toEqual(["self"]);
    expect(ownerChoices(a, a.organizations[1])).toEqual([
      "member",
      "organization",
    ]);
    expect(ownerChoices(a, undefined)).toEqual([]);
  });

  it("leaves out the organization when the app only has user owners", () => {
    const a = approval({ ownerTypes: ["user"] });
    expect(ownerChoices(a, a.organizations[1])).toEqual(["member"]);
  });
});

describe("approveBody", () => {
  const base = {
    approval: approval(),
    organizationId: "a",
    choice: "self" as const,
    memberId: undefined,
    selfId: "me",
  };

  it("sends the viewer as the owner", () => {
    expect(approveBody(base)).toEqual({
      organizationId: "a",
      owner: { type: "user", userId: "me" },
    });
  });

  it("waits for a member to be picked", () => {
    expect(approveBody({ ...base, choice: "member" })).toBeNull();
    expect(
      approveBody({ ...base, choice: "member", memberId: "u2" })?.owner
    ).toEqual({ type: "user", userId: "u2" });
  });

  it("makes the organization the owner", () => {
    expect(approveBody({ ...base, choice: "organization" })?.owner).toEqual({
      type: "organization",
    });
  });

  it("waits for an organization and an owner", () => {
    expect(approveBody({ ...base, organizationId: undefined })).toBeNull();
    expect(approveBody({ ...base, choice: undefined })).toBeNull();
  });

  it("keeps a re-enrolment's own owner and organization", () => {
    const reenrolment = {
      organization: { id: "o9" },
      owner: { type: "user", id: "u7" },
    } as unknown as DeviceApproval["reenrolment"];
    expect(
      approveBody({
        ...base,
        approval: approval({ reenrolment }),
        organizationId: undefined,
        choice: undefined,
      })
    ).toEqual({
      organizationId: "o9",
      owner: { type: "user", userId: "u7" },
    });
  });
});

describe("approvalErrorMessage", () => {
  it.each([
    [{ status: 404, code: "not_found" }, /No request has this code/],
    [{ status: 409, code: "already_decided" }, /already approved or denied/],
    [{ status: 410, code: "expired_token" }, /has expired/],
    [{ status: 429, retryAfterSeconds: 30 }, /Try again in 30 seconds/],
    [{ status: 429, retryAfterSeconds: 300 }, /Try again in 5 minutes/],
    [{ status: 429 }, /Wait a few minutes/],
    [{ status: 409, code: "device_limit_reached" }, /most devices/],
    [{ status: 409, code: "device_not_awaiting_reenrolment" }, /no longer/],
    [{ status: 400, code: "device_owner_not_member" }, /active person/],
    [
      {
        status: 403,
        code: "forbidden",
        description: "A device cannot approve devices",
      },
      /may not approve this request: A device cannot/,
    ],
    [{ status: 500, description: "Boom" }, /^Boom$/],
  ])("names the refusal %o", (refusal, expected) => {
    expect(
      approvalErrorMessage({
        code: undefined,
        description: undefined,
        ...refusal,
      })
    ).toMatch(expected);
  });
});

describe("formatUserCodeInput", () => {
  it.each([
    ["bcdf", "BCDF"],
    ["bcdfg", "BCDF-G"],
    ["bcdf-ghjk", "BCDF-GHJK"],
    [" bcdf ghjk ", "BCDF-GHJK"],
    ["BCDFGHJKLM", "BCDF-GHJK"],
    ["a1e-bcd", "BCD"],
  ])("turns %j into %j", (input, expected) => {
    expect(formatUserCodeInput(input)).toBe(expected);
  });
});
