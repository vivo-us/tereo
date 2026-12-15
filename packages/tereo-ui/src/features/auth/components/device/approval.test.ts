import type { DeviceApproval } from "./approval";
import { describe, expect, it } from "vitest";
import {
  approvalErrorMessage,
  approveBody,
  enrollableOrganizations,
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
  it("names each refusal", () => {
    expect(approvalErrorMessage(404, "not_found", undefined)).toMatch(
      /expired/
    );
    expect(approvalErrorMessage(429, undefined, undefined)).toMatch(/Too many/);
    expect(approvalErrorMessage(409, "device_limit_reached", "x")).toMatch(
      /most devices/
    );
    expect(approvalErrorMessage(403, "forbidden", "x")).toMatch(/may not/);
    expect(approvalErrorMessage(500, undefined, "Boom")).toBe("Boom");
  });
});
