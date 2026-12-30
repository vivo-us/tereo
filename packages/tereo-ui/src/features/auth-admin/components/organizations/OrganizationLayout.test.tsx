import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationDetails } from "./OrganizationDetails";
import { OrganizationMembers } from "./OrganizationMembers";
import { MemoryRouter, Route, Routes } from "react-router";
import { OrganizationGroups } from "./OrganizationGroups";
import { OrganizationLayout } from "./OrganizationLayout";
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

const renderPage = (page = "") =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[`/auth-admin/organizations/o1${page}`]}>
        <Routes>
          <Route
            path="/auth-admin/organizations/:organizationId"
            element={<OrganizationLayout />}
          >
            <Route index element={<OrganizationDetails />} />
            <Route path="members" element={<OrganizationMembers />} />
            <Route path="groups" element={<OrganizationGroups />} />
          </Route>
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

const requested = (prefix: string) =>
  authMock.axios.get.mock.calls.some(([url]) => String(url).startsWith(prefix));

describe("OrganizationLayout", () => {
  it("shows only the details at the organization's own address", async () => {
    authMock.permissions = ["tereo.organizations.read", "tereo.groups.read"];
    renderPage();

    expect(await screen.findByText("Organization Details")).toBeVisible();
    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(document.title).toBe("Acme · Tereo");
    expect(requested("/v1/admin/organizations/o1/")).toBe(false);
    expect(requested("/v1/admin/groups")).toBe(false);
  });

  it("keeps the header while its links move between the pages", async () => {
    authMock.permissions = ["tereo.organizations.write", "tereo.groups.read"];
    renderPage();

    fireEvent.click(await screen.findByRole("link", { name: "Members" }));
    expect(
      await screen.findByText("No members in this organization")
    ).toBeVisible();
    expect(screen.queryByText("Organization Details")).toBeNull();
    expect(document.title).toBe("Members · Acme · Tereo");

    fireEvent.click(screen.getByRole("link", { name: "Groups" }));
    expect(await screen.findByText("Support")).toBeVisible();
    expect(document.title).toBe("Groups · Acme · Tereo");
    expect(
      screen.getByRole("heading", { name: "Acme", level: 1 })
    ).toBeVisible();
    expect(screen.getByTitle("Edit")).toBeVisible();
  });
});

describe("OrganizationMembers guest invites", () => {
  it("hides Invite Guest from a guest inviter outside the organization", async () => {
    authMock.permissions = [
      "tereo.organizations.read",
      "tereo.users.guests.write",
    ];
    authMock.organizations = [membership("o2")];
    renderPage("/members");

    expect(await screen.findByText("Members (0)")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Invite Guest" })).toBeNull();
  });

  it("shows it to a guest inviter who belongs to the organization", async () => {
    authMock.permissions = [
      "tereo.organizations.read",
      "tereo.users.guests.write",
    ];
    authMock.organizations = [membership("o1")];
    renderPage("/members");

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
    renderPage("/members");

    expect(
      await screen.findByRole("button", { name: "Invite Guest" })
    ).toBeVisible();
  });
});

describe("OrganizationGroups", () => {
  it("lists the organization's groups", async () => {
    authMock.permissions = ["tereo.organizations.read", "tereo.groups.read"];
    renderPage("/groups");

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

  it("goes back to the details for someone who cannot read the groups", async () => {
    authMock.permissions = ["tereo.organizations.read"];
    renderPage("/groups");

    expect(await screen.findByText("Organization Details")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Groups" })).toBeNull();
    expect(requested("/v1/admin/groups")).toBe(false);
  });
});

describe("OrganizationMembers member invites", () => {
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
    renderPage("/members");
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
    renderPage("/members");
    await screen.findByText("Members (0)");
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull();
  });
});
