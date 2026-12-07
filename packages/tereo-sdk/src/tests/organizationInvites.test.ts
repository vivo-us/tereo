import { OrganizationsClient } from "../clients/organizations.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CORE_CLIENT } from "../handler.js";

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("../utils/tryHandleRequest.js", () => ({ tryHandleRequest: send }));

const ORG = "00000000-0000-7000-8000-0000000000a1";
const INVITE = "00000000-0000-7000-8000-0000000000b1";

const invite = {
  id: INVITE,
  organizationId: ORG,
  email: "new@example.com",
  role: "member",
  status: "pending",
  emailed: false,
  emailStatus: null,
  invitedBy: "00000000-0000-7000-8000-0000000000c1",
  expiresAt: "2026-12-14T00:00:00.000Z",
  createdAt: "2026-12-07T00:00:00.000Z",
  respondedAt: null,
  acceptedUserId: null,
};

beforeEach(() => send.mockReset());

describe("core.organizations.invites", () => {
  const { invites } = new OrganizationsClient();

  it("create posts the body and returns the link", async () => {
    send.mockResolvedValue({
      data: { ...invite, link: "https://x/invite?token=t" },
    });
    const created = await invites.create(ORG, {
      email: "new@example.com",
      role: "member",
    });
    expect(created.link).toBe("https://x/invite?token=t");
    expect(send.mock.calls[0][0]).toMatchObject({
      clientName: CORE_CLIENT,
      method: "POST",
      url: `/v1/admin/organizations/${ORG}/invites`,
      data: { email: "new@example.com", role: "member" },
    });
  });

  it("list sends filter[...] params and returns a page", async () => {
    send.mockResolvedValue({
      data: { data: [invite], hasMore: false, limit: 50, nextCursor: null },
    });
    const page = await invites.list(ORG, {
      status: ["pending", "expired"],
      role: "admin",
      emailContains: "example",
      limit: 10,
      includeTotal: true,
    });
    expect(page.prevCursor).toBeNull();
    expect(page.data).toEqual([invite]);
    expect(send.mock.calls[0][0]).toMatchObject({
      method: "GET",
      url: `/v1/admin/organizations/${ORG}/invites`,
      params: {
        limit: 10,
        includeTotal: true,
        "filter[status]": "pending,expired",
        "filter[status_op]": "in",
        "filter[role]": "admin",
        "filter[email]": "example",
        "filter[email_op]": "contains",
      },
    });
  });

  it("list: email wins over emailContains, which is then not sent", async () => {
    send.mockResolvedValue({
      data: { data: [], hasMore: false, limit: 50, nextCursor: null },
    });
    await invites.list(ORG, { email: "a@example.com", emailContains: "exam" });
    expect(send.mock.calls[0][0].params).toEqual({
      "filter[email]": "a@example.com",
    });
  });

  it("list: a single status, an exact email and sorting send plain params", async () => {
    send.mockResolvedValue({
      data: { data: [], hasMore: false, limit: 50, nextCursor: null },
    });
    await invites.list(ORG, {
      status: "pending",
      email: "a@example.com",
      sort: "email",
      cursor: "c1",
    });
    expect(send.mock.calls[0][0].params).toEqual({
      "filter[status]": "pending",
      "filter[email]": "a@example.com",
      sort: "email",
      cursor: "c1",
    });
  });

  it("list: several roles use the in operator, and an empty array sends nothing", async () => {
    send.mockResolvedValue({
      data: { data: [], hasMore: false, limit: 50, nextCursor: null },
    });
    await invites.list(ORG, { role: ["owner", "admin"], status: [] });
    expect(send.mock.calls[0][0].params).toEqual({
      "filter[role]": "owner,admin",
      "filter[role_op]": "in",
    });
  });

  it("list: a one-element array still uses the in operator", async () => {
    send.mockResolvedValue({
      data: { data: [], hasMore: false, limit: 50, nextCursor: null },
    });
    await invites.list(ORG, { status: ["expired"] });
    expect(send.mock.calls[0][0].params).toEqual({
      "filter[status]": "expired",
      "filter[status_op]": "in",
    });
  });

  it("list without a query sends no params beyond none", async () => {
    send.mockResolvedValue({
      data: { data: [], hasMore: false, limit: 50, nextCursor: null },
    });
    await invites.list(ORG);
    expect(send.mock.calls[0][0].params).toEqual({});
  });

  it("get reads one invite", async () => {
    send.mockResolvedValue({ data: invite });
    expect(await invites.get(ORG, INVITE)).toEqual(invite);
    expect(send.mock.calls[0][0]).toMatchObject({
      method: "GET",
      url: `/v1/admin/organizations/${ORG}/invites/${INVITE}`,
    });
  });

  it("revoke posts to /revoke", async () => {
    send.mockResolvedValue({ data: { ...invite, status: "revoked" } });
    expect((await invites.revoke(ORG, INVITE)).status).toBe("revoked");
    expect(send.mock.calls[0][0]).toMatchObject({
      method: "POST",
      url: `/v1/admin/organizations/${ORG}/invites/${INVITE}/revoke`,
    });
  });

  it("resend posts to /resend", async () => {
    send.mockResolvedValue({ data: { ...invite, emailStatus: "pending" } });
    expect((await invites.resend(ORG, INVITE)).emailStatus).toBe("pending");
    expect(send.mock.calls[0][0]).toMatchObject({
      method: "POST",
      url: `/v1/admin/organizations/${ORG}/invites/${INVITE}/resend`,
    });
  });
});
