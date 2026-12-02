import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock, sentIfMatch } from "@/testing/authMock";
import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import GroupRolesModal from "./GroupRolesModal";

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
    if (url === "/v1/admin/groups/g1/roles") {
      return {
        data: {
          data: [{ ...role, serviceId: null }],
          nextCursor: null,
          prevCursor: null,
        },
        headers: { etag: '"with-roles"' },
      };
    }
    // A fresher read of the group than the roles the modal shows.
    if (url === "/v1/admin/groups/g1") {
      return { data: { id: "g1" }, headers: { etag: '"later"' } };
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

describe("GroupRolesModal", () => {
  it("saves the roles it shows with the ETag they were read with", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <GroupRolesModal
        groupId="g1"
        organizational={false}
        show
        onClose={() => {}}
      />
    );

    expect(await screen.findByLabelText("Reader")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save Roles" }));

    await waitFor(() =>
      expect(authMock.axios.put).toHaveBeenCalledWith(
        "/v1/admin/groups/g1/roles",
        { roleIds: ["r1"] },
        sentIfMatch('"with-roles"')
      )
    );
  });
});
