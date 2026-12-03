import type { AccountProfile } from "@/features/auth-admin/api/account/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { MyAccountPage } from "./MyAccountPage";
import { authMock } from "@/testing/authMock";
import { MemoryRouter } from "react-router";

vi.mock("@/lib/auth", async () => ({
  ...(await import("@/testing/authMock")).mockAuthModule(),
  useLogout: () => vi.fn(),
}));

const profile: AccountProfile = {
  id: "u1",
  email: "ada@example.com",
  name: "Ada",
  isActive: true,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  photoUrl: null,
  hasPassword: true,
  emailVerified: false,
  emailVerifiedAt: null,
  roles: [],
  permissions: [],
  totp: {
    enabled: false,
    enabledAt: null,
    recoveryCodesRemaining: 0,
    required: false,
  },
};

const renderPage = (data: AccountProfile) => {
  authMock.axios.get.mockImplementation(async (path: string) => {
    if (String(path).endsWith("/sessions"))
      return { data: { data: [], hasMore: false, nextCursor: null } };
    if (String(path).endsWith("/me")) return { data };
    return { data: [] };
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MyAccountPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

beforeEach(() => {
  authMock.axios.get.mockReset();
  authMock.axios.post.mockReset();
  authMock.axios.post.mockResolvedValue({ data: undefined });
});

describe("MyAccountPage verification banner", () => {
  it("shows for an unverified user and resends", async () => {
    renderPage(profile);

    expect(
      await screen.findByText("Your email address isn't confirmed.")
    ).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Resend" }));
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/email-verification"
      )
    );
  });

  it("is absent once verified", async () => {
    renderPage({
      ...profile,
      emailVerified: true,
      emailVerifiedAt: "2026-10-02T00:00:00Z",
    });

    await screen.findByText("Account Details");
    expect(
      screen.queryByText("Your email address isn't confirmed.")
    ).toBeNull();
  });
});
