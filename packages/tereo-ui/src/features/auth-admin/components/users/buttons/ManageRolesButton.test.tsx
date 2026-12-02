import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock, sentIfMatch } from "@/testing/authMock";
import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import ManageRolesButton from "./ManageRolesButton";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const role = { id: "r1", name: "reader", displayName: "Reader" };

beforeEach(() => {
  authMock.permissions = ["tereo.admin"];
  authMock.axios.get.mockReset();
  authMock.axios.put.mockReset();
  authMock.axios.put.mockResolvedValue({ data: {} });
  authMock.axios.get.mockImplementation(async (url: string) => {
    if (url === "/v1/admin/users/u1/roles") {
      return {
        data: { userId: "u1", roles: [{ ...role, expiresAt: null }] },
        headers: { etag: '"with-roles"' },
      };
    }
    // A fresher read of the user than the roles the editor shows.
    if (url === "/v1/admin/users/u1") {
      return { data: { id: "u1" }, headers: { etag: '"later"' } };
    }
    if (url === "/v1/admin/roles") {
      return {
        data: {
          data: [{ ...role, isSystem: false, isActive: true }],
          hasMore: false,
          nextCursor: null,
        },
      };
    }
    throw new Error(`unexpected ${url}`);
  });
});

describe("ManageRolesButton", () => {
  it("saves the roles it shows with the ETag they were read with", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ManageRolesButton userId="u1" />);

    await user.click(screen.getByRole("button", { name: "Manage Roles" }));
    expect(await screen.findByLabelText("Reader")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save Roles" }));

    await waitFor(() =>
      expect(authMock.axios.put).toHaveBeenCalledWith(
        "/v1/admin/users/u1/roles",
        { roleIds: ["r1"] },
        sentIfMatch('"with-roles"')
      )
    );
  });
});
