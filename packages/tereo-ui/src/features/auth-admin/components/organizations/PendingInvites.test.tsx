import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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

describe("PendingInvites", () => {
  it("gives a long email its full text as a title", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PendingInvites orgId="o1" canRevoke />
      </QueryClientProvider>
    );
    expect(await screen.findByTitle(long)).toHaveClass("t-invite-cell");
  });
});
