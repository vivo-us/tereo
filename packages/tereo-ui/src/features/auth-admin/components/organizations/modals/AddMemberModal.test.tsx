import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock } from "@/testing/authMock";
import AddMemberModal from "./AddMemberModal";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

beforeEach(() => {
  // Without tereo.users.read the modal takes a user id.
  authMock.permissions = ["tereo.organizations.write"];
  Object.values(authMock.axios).forEach((fn) => fn.mockReset());
});

describe("AddMemberModal", () => {
  it("shows core's 409 for a user who is already a member", async () => {
    authMock.axios.post.mockRejectedValue(
      Object.assign(new Error("Conflict"), {
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            error: "conflict",
            error_description: "User is already a member of this organization",
          },
        },
      })
    );
    const onAdd = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AddMemberModal orgId="o1" show onAdd={onAdd} onClose={vi.fn()} />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByLabelText(/User ID/), {
      target: { value: "0190a000-0000-7000-8000-000000000001" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Member" }));

    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/admin/organizations/o1/members",
        {
          userId: "0190a000-0000-7000-8000-000000000001",
          memberRole: "member",
        }
      )
    );
    expect(
      await screen.findByText("User is already a member of this organization")
    ).toBeVisible();
    expect(onAdd).not.toHaveBeenCalled();
  });
});
