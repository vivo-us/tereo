import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PendingInvites } from "./PendingInvites";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const long = `${"a".repeat(100)}@example.com`;

beforeEach(() => {
  authMock.axios.get.mockReset();
  authMock.axios.get.mockResolvedValue({
    data: {
      data: [
        {
          id: "i1",
          organizationId: "o1",
          email: long,
          role: "member",
          status: "pending",
          emailed: true,
          emailStatus: "sent",
          invitedBy: "u1",
          expiresAt: "2026-12-14T00:00:00Z",
          createdAt: "2026-12-07T00:00:00Z",
          respondedAt: null,
          acceptedUserId: null,
        },
      ],
      hasMore: false,
      nextCursor: null,
    },
  });
});

const invite = (id: string, over: Record<string, unknown>) => ({
  id,
  organizationId: "o1",
  email: `${id}@example.com`,
  role: "member",
  status: "pending",
  emailed: true,
  emailStatus: "sent",
  invitedBy: "u1",
  expiresAt: "2026-12-14T00:00:00Z",
  createdAt: "2026-12-07T00:00:00Z",
  respondedAt: null,
  acceptedUserId: null,
  ...over,
});

const renderInvites = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PendingInvites orgId="o1" canRevoke />
    </QueryClientProvider>
  );

describe("PendingInvites", () => {
  it("shows the email status, and Resend only for emailed invites", async () => {
    authMock.axios.get.mockResolvedValue({
      data: {
        data: [
          invite("sent", { emailStatus: "sent" }),
          invite("sending", { emailStatus: "pending" }),
          invite("failed", { emailStatus: "failed" }),
          invite("plain", { emailed: false, emailStatus: null }),
          invite("mystery", { emailStatus: "unknown" }),
        ],
        hasMore: false,
        nextCursor: null,
      },
    });
    renderInvites();

    expect(await screen.findByText("Sent")).toBeInTheDocument();
    expect(screen.getByText("Sending")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Resend" })).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: "Revoke" })).toHaveLength(5);
  });

  it("Resend posts to the invite's resend route", async () => {
    authMock.axios.get.mockResolvedValue({
      data: {
        data: [invite("failed", { emailStatus: "failed" })],
        hasMore: false,
        nextCursor: null,
      },
    });
    authMock.axios.post.mockResolvedValue({ data: {} });
    renderInvites();

    fireEvent.click(await screen.findByRole("button", { name: "Resend" }));

    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/admin/organizations/o1/invites/failed/resend"
      )
    );
  });

  it("gives a long email its full text as a title", async () => {
    renderInvites();
    expect(await screen.findByTitle(long)).toHaveClass("t-invite-cell");
  });
});
