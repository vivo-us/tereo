import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { OrganizationDetail } from "./OrganizationDetail";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const organization = {
  id: "o1",
  name: "Acme",
  slug: "acme",
  code: "ACME",
  isDefault: false,
  isActive: true,
  archivedAt: null,
  memberCount: 0,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};

const renderDetail = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={["/auth-admin/organizations/o1"]}>
        <Routes>
          <Route
            path="/auth-admin/organizations/:organizationId"
            element={<OrganizationDetail />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(() => {
  authMock.organizations = [];
  authMock.axios.get.mockReset();
  authMock.axios.get.mockImplementation(async (url: string) => {
    if (url === "/v1/admin/organizations/o1") return { data: organization };
    if (url === "/v1/admin/organizations/o1/members") {
      return { data: { data: [], hasMore: false, nextCursor: null } };
    }
    if (url.startsWith("/v1/admin/groups?")) {
      return {
        data: {
          data: [
            {
              id: "g1",
              organizationId: "o1",
              slug: "support",
              name: "Support",
              description: null,
              definitionSource: "local",
              membershipSource: "local",
              unprovisionedAt: null,
              archivedAt: null,
              createdAt: "2026-10-01T00:00:00Z",
              updatedAt: "2026-10-01T00:00:00Z",
              memberCount: 3,
            },
          ],
          hasMore: false,
          limit: 25,
          nextCursor: null,
        },
      };
    }
    throw new Error(`unexpected GET ${url}`);
  });
});

const membership = (id: string) => ({
  id,
  name: id,
  slug: id,
  memberRole: "member",
});

describe("OrganizationDetail guest invites", () => {
  it("hides Invite Guest from a guest inviter outside the organization", async () => {
    authMock.permissions = [
      "tereo.organizations.read",
      "tereo.users.guests.write",
    ];
    authMock.organizations = [membership("o2")];
    renderDetail();

    expect(await screen.findByText("Organization Details")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Invite Guest" })).toBeNull();
  });

  it("shows it to a guest inviter who belongs to the organization", async () => {
    authMock.permissions = [
      "tereo.organizations.read",
      "tereo.users.guests.write",
    ];
    authMock.organizations = [membership("o1")];
    renderDetail();

    expect(
      await screen.findByRole("button", { name: "Invite Guest" })
    ).toBeVisible();
  });

  it("shows it to a guest inviter holding tereo.organizations.write", async () => {
    authMock.permissions = [
      "tereo.organizations.read",
      "tereo.organizations.write",
      "tereo.users.guests.write",
    ];
    renderDetail();

    expect(
      await screen.findByRole("button", { name: "Invite Guest" })
    ).toBeVisible();
  });
});

describe("OrganizationDetail groups", () => {
  it("lists the organization's groups on the Groups tab", async () => {
    authMock.permissions = ["tereo.organizations.read", "tereo.groups.read"];
    renderDetail();

    fireEvent.click(await screen.findByRole("tab", { name: "Groups" }));

    expect(await screen.findByText("Support")).toBeVisible();
    expect(
      authMock.axios.get.mock.calls.some(([url]) =>
        decodeURIComponent(String(url)).includes("filter[organizationId]=o1")
      )
    ).toBe(true);
    // Core hides archived groups unless includeArchived is set.
    expect(
      authMock.axios.get.mock.calls.some(([url]) =>
        /[?&](includeArchived|archived)=/.test(String(url))
      )
    ).toBe(false);
  });

  it("hides the tab from someone who cannot read the groups", async () => {
    authMock.permissions = ["tereo.organizations.read"];
    renderDetail();

    await screen.findByText("Organization Details");
    expect(screen.queryByRole("tab", { name: "Groups" })).toBeNull();
  });
});

describe("OrganizationDetail member invites", () => {
  const openInvite = async (permissions: string[], role?: string) => {
    authMock.permissions = permissions;
    authMock.organizations = role
      ? [{ ...membership("o1"), memberRole: role }]
      : [];
    authMock.axios.get.mockImplementation(async (url: string) => {
      if (url === "/v1/admin/organizations/o1") return { data: organization };
      if (url.startsWith("/v1/admin/organizations/o1/")) {
        return { data: { data: [], hasMore: false, nextCursor: null } };
      }
      throw new Error(`unexpected GET ${url}`);
    });
    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Invite" }));
    return [
      ...(screen.getByLabelText("Role") as HTMLSelectElement).options,
    ].map((o) => o.textContent);
  };

  it("an organization admin may not invite an owner", async () => {
    expect(await openInvite(["tereo.organizations.read"], "admin")).toEqual([
      "Admin",
      "Member",
    ]);
  });

  it("an organization owner may invite any role", async () => {
    expect(await openInvite(["tereo.organizations.read"], "owner")).toEqual([
      "Owner",
      "Admin",
      "Member",
    ]);
  });

  it("a platform writer may invite any role", async () => {
    expect(await openInvite(["tereo.organizations.write"])).toEqual([
      "Owner",
      "Admin",
      "Member",
    ]);
  });

  it("a plain member has no Invite button", async () => {
    authMock.permissions = ["tereo.organizations.read"];
    authMock.organizations = [{ ...membership("o1"), memberRole: "member" }];
    renderDetail();
    await screen.findByText("Members (0)");
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull();
  });
});

describe("OrganizationDetail members", () => {
  it("keeps Remove on its member when the list reloads with a row above", async () => {
    authMock.permissions = ["tereo.admin"];
    const member = (email: string) => ({
      memberRole: "member",
      user: { id: email, email, name: null, isActive: true },
    });
    let members = [member("opened@example.com")];
    const get = authMock.axios.get.getMockImplementation()!;
    authMock.axios.get.mockImplementation(async (url: string) =>
      url === "/v1/admin/organizations/o1/members"
        ? { data: { data: members, hasMore: false, nextCursor: null } }
        : get(url)
    );
    renderDetail();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));

    members = [member("new@example.com"), ...members];
    fireEvent(window, new Event("offline"));
    fireEvent(window, new Event("online"));

    expect(await screen.findByText("new@example.com")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Remove opened@example.com from this organization?"
    );
  });
});
