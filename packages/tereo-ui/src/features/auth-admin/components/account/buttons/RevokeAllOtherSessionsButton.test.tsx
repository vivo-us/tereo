import RevokeAllOtherSessionsButton from "./RevokeAllOtherSessionsButton";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () => ({
  ...(await import("@/testing/authMock")).mockAuthModule(),
  useLogout: () => ({ mutate: vi.fn() }),
}));

const renderButton = (others: number) => {
  authMock.axios.get.mockResolvedValue({
    data: {
      data: others ? [{ id: "s1" }] : [],
      hasMore: others > 1,
      limit: 1,
      nextCursor: null,
      prevCursor: null,
      total: others,
    },
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RevokeAllOtherSessionsButton />
    </QueryClientProvider>
  );
};

beforeEach(() => {
  Object.values(authMock.axios).forEach((fn) => fn.mockReset());
});

describe("RevokeAllOtherSessionsButton", () => {
  it("counts the other sessions from the server, wherever the current one is", async () => {
    renderButton(7);
    fireEvent.click(
      await screen.findByRole("button", { name: "Revoke All Other Sessions" })
    );
    expect(
      await screen.findByText(/revoke 7 other session\(s\)/)
    ).toBeVisible();
    expect(authMock.axios.get).toHaveBeenCalledWith("/v1/account/sessions", {
      params: { excludeCurrent: "true", includeTotal: "true", limit: 1 },
    });
  });

  it("hides itself with no other session", async () => {
    renderButton(0);
    await vi.waitFor(() => expect(authMock.axios.get).toHaveBeenCalled());
    expect(
      screen.queryByRole("button", { name: "Revoke All Other Sessions" })
    ).toBeNull();
  });
});
