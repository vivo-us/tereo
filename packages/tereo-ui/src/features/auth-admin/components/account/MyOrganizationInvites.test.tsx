import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MyOrganizationInvites } from "./MyOrganizationInvites";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const row = {
  id: "i1",
  organizationId: "o1",
  organization: { id: "o1", name: "Acme", slug: "acme" },
  email: "jane@customer.com",
  role: "admin",
  status: "pending",
  emailed: true,
  invitedBy: "u1",
  expiresAt: "2026-12-14T00:00:00Z",
  createdAt: "2026-12-07T00:00:00Z",
  respondedAt: null,
  acceptedUserId: null,
};

const renderList = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MyOrganizationInvites />
    </QueryClientProvider>
  );

beforeEach(() => {
  authMock.axios.get.mockReset();
  authMock.axios.post.mockReset();
  authMock.axios.get.mockResolvedValue({
    data: { data: [row], hasMore: false, nextCursor: null },
  });
  authMock.axios.post.mockResolvedValue({
    data: {
      organization: { id: "o1", name: "Acme", slug: "acme" },
      role: "admin",
    },
  });
});

describe("MyOrganizationInvites", () => {
  it("lists the invites and accepts one by id", async () => {
    const user = userEvent.setup();
    renderList();

    expect(await screen.findByText("Acme")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Accept" }));

    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/organization-invites/i1/accept"
      )
    );
  });

  it("gives a long organization name its full text as a title", async () => {
    const long = "A".repeat(120);
    authMock.axios.get.mockResolvedValue({
      data: {
        data: [
          { ...row, organization: { id: "o1", name: long, slug: "acme" } },
        ],
        hasMore: false,
        nextCursor: null,
      },
    });
    renderList();
    expect(await screen.findByTitle(long)).toHaveClass("t-invite-cell");
  });

  it("declines one by id", async () => {
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: "Decline" }));

    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/organization-invites/i1/decline"
      )
    );
  });

  it("renders nothing when there are none", async () => {
    authMock.axios.get.mockResolvedValue({
      data: { data: [], hasMore: false, nextCursor: null },
    });
    const { container } = renderList();
    await waitFor(() => expect(authMock.axios.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
