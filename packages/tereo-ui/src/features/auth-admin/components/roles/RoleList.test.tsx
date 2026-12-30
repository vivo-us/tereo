import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Role } from "@/features/auth-admin/api/roles/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { authMock } from "@/testing/authMock";
import { MemoryRouter } from "react-router";
import { RoleList } from "./RoleList";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const role = (over: Partial<Role>): Role => ({
  id: "r1",
  name: "support",
  displayName: "Support",
  description: null,
  isSystem: false,
  serviceId: null,
  service: null,
  isActive: true,
  archivedAt: null,
  retiredAt: null,
  requires2fa: false,
  guestAssignable: false,
  provisioned: false,
  unprovisionedAt: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  permissions: [],
  ...over,
});

const renderList = async (roles: Role[]) => {
  authMock.axios.get.mockResolvedValue({
    data: { data: roles, hasMore: false, limit: 25, nextCursor: null },
  });
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <RoleList />
      </QueryClientProvider>
    </MemoryRouter>
  );
  await screen.findByRole("link", { name: roles[0].name });
};

const actions = () => screen.queryByRole("columnheader", { name: "Actions" });

describe("RoleList's Actions column", () => {
  beforeEach(() => {
    authMock.permissions = ["tereo.roles.read", "tereo.roles.archive"];
  });

  it("is hidden while no listed role can be archived or restored", async () => {
    await renderList([
      role({}),
      role({ id: "r2", name: "system", isSystem: true, isActive: false }),
      role({ id: "r3", name: "declared", provisioned: true, isActive: false }),
    ]);

    expect(actions()).toBeNull();
  });

  it("shows once a role can be", async () => {
    await renderList([
      role({}),
      role({ id: "r2", name: "old", isActive: false }),
    ]);

    expect(actions()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Archive" })).toBeInTheDocument();
  });

  it("stays hidden without the permission to archive", async () => {
    authMock.permissions = ["tereo.roles.read"];
    await renderList([role({ isActive: false })]);

    expect(actions()).toBeNull();
  });
});
