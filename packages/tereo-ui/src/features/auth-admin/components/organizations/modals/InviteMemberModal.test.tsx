import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InviteMemberModal from "./InviteMemberModal";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";
import { AxiosError } from "axios";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const invite = {
  id: "i1",
  organizationId: "o1",
  email: "new@person.test",
  role: "member",
  status: "pending",
  emailed: true,
  invitedBy: "u1",
  expiresAt: "2026-12-14T00:00:00Z",
  createdAt: "2026-12-07T00:00:00Z",
  respondedAt: null,
  acceptedUserId: null,
};

const renderModal = (
  roles: ("owner" | "admin" | "member")[],
  onClose = vi.fn()
) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <InviteMemberModal orgId="o1" roles={roles} show onClose={onClose} />
    </QueryClientProvider>
  );

const roleOptions = () =>
  [...(screen.getByLabelText("Role") as HTMLSelectElement).options].map(
    (o) => o.textContent
  );

beforeEach(() => {
  authMock.axios.post.mockReset();
});

describe("InviteMemberModal", () => {
  it("offers an admin's ceiling: no Owner", () => {
    renderModal(["admin", "member"]);
    expect(roleOptions()).toEqual(["Admin", "Member"]);
  });

  it("offers an owner every role", () => {
    renderModal(["owner", "admin", "member"]);
    expect(roleOptions()).toEqual(["Owner", "Admin", "Member"]);
  });

  it("posts exactly the email and the role", async () => {
    const user = userEvent.setup();
    authMock.axios.post.mockResolvedValue({ data: invite });
    renderModal(["admin", "member"]);

    await user.type(screen.getByLabelText(/^Email/), " new@person.test ");
    await user.selectOptions(screen.getByLabelText("Role"), "admin");
    await user.click(screen.getByRole("button", { name: "Send invite" }));

    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/admin/organizations/o1/invites",
        { email: "new@person.test", role: "admin" }
      )
    );
    expect(await screen.findByText(/invite was sent/i)).toBeVisible();
    expect(screen.getByText("Invite sent")).toBeVisible();
  });

  it("shows the link to copy when core did not send email", async () => {
    const user = userEvent.setup();
    authMock.axios.post.mockResolvedValue({
      data: {
        ...invite,
        emailed: false,
        link: "https://core.test/invite?token=abc",
      },
    });
    renderModal(["member"]);

    await user.type(screen.getByLabelText(/^Email/), "new@person.test");
    await user.click(screen.getByRole("button", { name: "Send invite" }));

    expect(await screen.findByText(/token=abc/)).toBeVisible();
    expect(screen.getByText("Invite created")).toBeVisible();
    expect(screen.queryByText("Invite sent")).toBeNull();
  });

  it("keeps a link shown once through Escape, during the request and after", async () => {
    const user = userEvent.setup();
    let answer: (res: unknown) => void = () => {};
    authMock.axios.post.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const onClose = vi.fn();
    renderModal(["member"], onClose);

    await user.type(screen.getByLabelText(/^Email/), "new@person.test");
    await user.click(screen.getByRole("button", { name: "Send invite" }));
    await user.keyboard("{Escape}");
    answer({
      data: {
        ...invite,
        emailed: false,
        link: "https://core.test/invite?token=abc",
      },
    });
    expect(await screen.findByText(/token=abc/)).toBeVisible();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says when the person is already a member", async () => {
    const user = userEvent.setup();
    authMock.axios.post.mockRejectedValue(
      new AxiosError("x", undefined, undefined, undefined, {
        status: 409,
        data: { error: "already_member" },
      } as never)
    );
    renderModal(["member"]);

    await user.type(screen.getByLabelText(/^Email/), "new@person.test");
    await user.click(screen.getByRole("button", { name: "Send invite" }));

    expect(
      await screen.findByText("That person is already a member.")
    ).toBeVisible();
  });
});
