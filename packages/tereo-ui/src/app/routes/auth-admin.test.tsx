import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { authAdminRoute } from "./auth-admin";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const group = {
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
  memberCount: 0,
};

const renderAt = (path: string) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider
        router={createMemoryRouter(
          [authAdminRoute, { path: "/account", element: <p>Account page</p> }],
          { initialEntries: [path] }
        )}
      />
    </QueryClientProvider>
  );

beforeEach(() => {
  authMock.permissions = [];
  authMock.organizations = [];
  authMock.axios.get.mockReset();
  authMock.axios.get.mockImplementation(async (url: string) => {
    if (String(url).endsWith("/members")) {
      return {
        data: { data: [], hasMore: false, limit: 50, nextCursor: null },
      };
    }
    if (String(url).endsWith("/roles")) {
      return { data: { data: [], nextCursor: null } };
    }
    return { data: group };
  });
});

describe("the group's pages", () => {
  const pages = [
    ["", "Group Details"],
    ["/members", "No members in this group"],
    ["/roles", "This group holds no roles"],
  ];

  it.each(pages)(
    "opens %s for an organization admin without tereo.groups.*",
    async (page, text) => {
      authMock.organizations = [
        { id: "o1", name: "Acme", slug: "acme", memberRole: "admin" },
      ];
      renderAt(`/auth-admin/groups/g1${page}`);

      expect(await screen.findByText(text)).toBeVisible();
    }
  );

  it.each(pages)("opens %s for tereo.groups.read", async (page, text) => {
    authMock.permissions = ["tereo.groups.read"];
    renderAt(`/auth-admin/groups/g1${page}`);

    expect(await screen.findByText(text)).toBeVisible();
  });

  it.each(["", "/members", "/roles"])(
    "sends a plain member without tereo.groups.read from %s to their account",
    async (page) => {
      authMock.organizations = [
        { id: "o1", name: "Acme", slug: "acme", memberRole: "member" },
      ];
      renderAt(`/auth-admin/groups/g1${page}`);

      expect(await screen.findByText("Account page")).toBeVisible();
    }
  );
});

describe("the organization's pages", () => {
  const organization = {
    id: "o1",
    name: "Acme",
    slug: "acme",
    archivedAt: null,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
  };

  beforeEach(() => {
    authMock.axios.get.mockImplementation(async (url: string) =>
      url === "/v1/admin/organizations/o1"
        ? { data: organization }
        : { data: { data: [], hasMore: false, nextCursor: null } }
    );
  });

  it.each([
    ["", "Organization Details"],
    ["/members", "No members in this organization"],
    ["/groups", "No groups found"],
  ])("opens %s by its own address", async (page, text) => {
    authMock.permissions = ["tereo.organizations.read", "tereo.groups.read"];
    renderAt(`/auth-admin/organizations/o1${page}`);

    expect(await screen.findByText(text)).toBeVisible();
  });

  it.each(["", "/members", "/groups"])(
    "keeps %s from someone without tereo.organizations.read",
    async (page) => {
      renderAt(`/auth-admin/organizations/o1${page}`);

      expect(await screen.findByText("Account page")).toBeVisible();
    }
  );
});

describe("the role's pages", () => {
  const role = {
    id: "r1",
    name: "support",
    displayName: "Support",
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    permissions: [],
  };

  beforeEach(() => {
    authMock.axios.get.mockImplementation(async (url: string) =>
      url === "/v1/admin/roles/r1"
        ? { data: role }
        : { data: { data: [], hasMore: false, nextCursor: null } }
    );
  });

  it.each([
    ["", "Role Details"],
    ["/users", "No users assigned to this role"],
    ["/groups", "No group holds this role"],
  ])("opens %s for tereo.roles.read", async (page, text) => {
    authMock.permissions = ["tereo.roles.read"];
    renderAt(`/auth-admin/roles/r1${page}`);

    expect(await screen.findByText(text)).toBeVisible();
  });

  it.each(["", "/users", "/groups"])(
    "keeps %s from someone without tereo.roles.read",
    async (page) => {
      renderAt(`/auth-admin/roles/r1${page}`);

      expect(await screen.findByText("Account page")).toBeVisible();
    }
  );
});
