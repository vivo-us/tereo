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

/** Scripts `GET /v1/admin/roles`; every other read keeps its answer. */
const answerRoleList = (answer: () => Promise<unknown>) => {
  const others = authMock.axios.get.getMockImplementation()!;
  authMock.axios.get.mockImplementation((url: string) =>
    url === "/v1/admin/roles" ? answer() : others(url)
  );
};

const open = async () => {
  const user = userEvent.setup();
  renderWithProviders(<ManageRolesButton userId="u1" />);
  await user.click(screen.getByRole("button", { name: "Manage Roles" }));
  return user;
};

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
    const user = await open();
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

  it("cannot save while the role list is loading", async () => {
    answerRoleList(() => new Promise(() => {}));
    await open();

    expect(screen.getByRole("button", { name: "Save Roles" })).toBeDisabled();
  });

  it("shows why the role list failed, and cannot save", async () => {
    answerRoleList(() => Promise.reject(new Error("down")));
    await open();

    expect(
      await screen.findByText(/^Could not load the roles/)
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Roles" })).toBeDisabled();
  });

  it("cannot save without the permission to list roles", async () => {
    authMock.permissions = ["tereo.users.write"];
    await open();

    expect(screen.getByText("tereo.roles.read")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Roles" })).toBeDisabled();
  });

  it("keeps a held role that is archived or inactive", async () => {
    const other = { id: "r2", name: "writer", displayName: "Writer" };
    answerRoleList(async () => ({
      data: {
        data: [{ ...other, isSystem: false, isActive: true }],
        hasMore: false,
        nextCursor: null,
      },
    }));
    const user = await open();

    const kept = await screen.findByLabelText("Reader (archived or inactive)");
    expect(kept).toBeChecked();
    expect(kept).toBeDisabled();
    await user.click(screen.getByLabelText("Writer"));
    await user.click(screen.getByRole("button", { name: "Save Roles" }));

    await waitFor(() =>
      expect(authMock.axios.put).toHaveBeenCalledWith(
        "/v1/admin/users/u1/roles",
        { roleIds: ["r2", "r1"] },
        sentIfMatch('"with-roles"')
      )
    );
  });
});
