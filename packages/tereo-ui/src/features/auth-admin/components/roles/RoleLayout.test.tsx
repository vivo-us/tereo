import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Role } from "@/features/auth-admin/api/roles/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { authMock } from "@/testing/authMock";
import { RoleDetails } from "./RoleDetails";
import { RoleGroups } from "./RoleGroups";
import { RoleLayout } from "./RoleLayout";
import { RoleUsers } from "./RoleUsers";

const granted = vi.hoisted(() => ({ all: true }));

vi.mock("@/lib/auth", async () => ({
  ...(await import("@/testing/authMock")).mockAuthModule(),
  useAuth: () => ({
    hasPermission: (p: string) => granted.all || !p.startsWith("tereo.groups."),
    organizations: [],
  }),
}));

const role: Role = {
  id: "r1",
  name: "support",
  displayName: "Support",
  description: null,
  isSystem: false,
  serviceId: null,
  service: null,
  isActive: false,
  archivedAt: null,
  retiredAt: null,
  requires2fa: false,
  guestAssignable: false,
  provisioned: false,
  unprovisionedAt: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  permissions: [],
};

const users = [
  {
    id: "a1",
    userId: "u1",
    assignedAt: "2026-10-01T00:00:00Z",
    email: "ada@example.com",
    name: "Ada",
    isActive: true,
    organizationId: null,
    organization: null,
    expiresAt: null,
  },
];

const groups = [
  {
    id: "g1",
    slug: "helpdesk",
    name: "Helpdesk",
    organizationId: null,
    organization: null,
    memberCount: 4,
  },
  {
    id: "g2",
    slug: "acme-support",
    name: "Acme support",
    organizationId: "o1",
    organization: { id: "o1", name: "Acme", slug: "acme" },
    memberCount: 2,
  },
];

const renderPage = (
  page: "" | "/users" | "/groups",
  data: Role,
  rows: object[] = users,
  heldBy: object[] = [],
  totals: { users?: number; groups?: number } = {}
) => {
  authMock.axios.get.mockImplementation(async (url: string) => {
    const path = String(url);
    if (path.endsWith("/users")) {
      return { data: { data: rows, total: totals.users } };
    }
    if (path.endsWith("/groups")) {
      return { data: { data: heldBy, total: totals.groups } };
    }
    return { data };
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[`/roles/r1${page}`]}>
        <Routes>
          <Route path="/roles/:roleId" element={<RoleLayout />}>
            <Route index element={<RoleDetails />} />
            <Route path="users" element={<RoleUsers />} />
            <Route path="groups" element={<RoleGroups />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

beforeEach(() => {
  authMock.axios.get.mockReset();
  granted.all = true;
});

const reads = () => authMock.axios.get.mock.calls.map(([url]) => url);

describe("RoleLayout", () => {
  it("shows the details and permissions, reading no holders, at the role's own address", async () => {
    renderPage("", {
      ...role,
      permissions: [
        {
          id: "p1",
          name: "tereo.webhooks.read",
          displayName: "Webhooks - Read",
          retired: false,
        } as NonNullable<Role["permissions"]>[number],
      ],
    });

    expect(await screen.findByText("Role Details")).toBeVisible();
    expect(screen.getByText("Webhooks - Read")).toBeVisible();
    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(document.title).toBe("Support · Tereo");
    expect(reads()).toEqual(["/v1/admin/roles/r1"]);
  });

  it("offers edit, archive and delete on a hand-made role", async () => {
    renderPage("", role);

    await screen.findByText("Role Details");
    expect(screen.getByTitle("Edit")).toBeInTheDocument();
    expect(screen.getByTitle("Archive")).toBeInTheDocument();
    expect(screen.getByTitle("Delete")).toBeInTheDocument();
    expect(
      screen.queryByText("Managed by provisioning")
    ).not.toBeInTheDocument();
  });

  it("counts every page's holders in the delete dialog", async () => {
    renderPage("", role, users, groups, { users: 120, groups: 61 });

    await screen.findByText("Role Details");
    fireEvent.click(screen.getByTitle("Delete"));
    expect(
      await screen.findByText(/120 users and 61 groups hold it/)
    ).toBeVisible();
  });

  it("badges a provisioned role and hides its edit, delete and permission controls", async () => {
    renderPage("", { ...role, provisioned: true });

    expect(await screen.findByText("Managed by provisioning")).toBeVisible();
    expect(screen.queryByTitle("Edit")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Archive")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /permissions/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByTitle(/permissions/i)).not.toBeInTheDocument();
  });

  it("holds the delete back until the holders are counted", async () => {
    renderPage("", role, users, groups);
    await screen.findByText("Role Details");
    const answer = authMock.axios.get.getMockImplementation()!;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    authMock.axios.get.mockImplementation(async (url: string) => {
      await gate;
      return answer(url);
    });

    fireEvent.click(screen.getByTitle("Delete"));
    expect(await screen.findByText(/Checking who holds it/)).toBeVisible();
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByRole("button", { name: /Delete/ })).toBeDisabled();

    release();
    expect(
      await screen.findByText(/1 user and 2 groups hold it/)
    ).toBeVisible();
    expect(dialog.getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("never calls a role unheld when its holders cannot be read", async () => {
    renderPage("", role);
    await screen.findByText("Role Details");
    authMock.axios.get.mockRejectedValue(new Error("down"));

    fireEvent.click(screen.getByTitle("Delete"));
    expect(
      await screen.findByText(/Could not check who holds it/)
    ).toBeVisible();
    expect(screen.queryByText(/No user or group holds it/)).toBeNull();
  });

  it("keeps user assignment controls on a provisioned role", async () => {
    renderPage("/users", { ...role, provisioned: true });

    expect(await screen.findByText("ada@example.com")).toBeVisible();
    expect(screen.getByTitle(/remove/i)).toBeInTheDocument();
  });

  it("lists the groups holding the role, with member counts and links", async () => {
    renderPage("/groups", role, users, groups);

    expect(await screen.findByText("Groups with this Role (2)")).toBeVisible();
    expect(screen.getByRole("link", { name: "Helpdesk" })).toHaveAttribute(
      "href",
      "/auth-admin/groups/g1"
    );
    expect(screen.getByText("4")).toBeVisible();
    expect(screen.getByRole("link", { name: "Acme" })).toHaveAttribute(
      "href",
      "/auth-admin/organizations/o1"
    );
    expect(reads()).not.toContain("/v1/admin/roles/r1/users");

    // The users table holds direct assignments only, each removable.
    fireEvent.click(screen.getByRole("link", { name: "Users" }));
    expect(await screen.findByText("Users with this Role (1)")).toBeVisible();
    expect(screen.getAllByTitle(/remove/i)).toHaveLength(1);
  });

  it("names a group without a link when the viewer cannot open it", async () => {
    granted.all = false;
    renderPage("/groups", role, users, groups);

    expect(await screen.findByText("Helpdesk")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Helpdesk" })).toBeNull();
  });
});
