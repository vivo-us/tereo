import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import GroupRolesModal from "./GroupRolesModal";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const role = (id: string, displayName: string) => ({
  id,
  name: id,
  displayName,
  serviceId: null,
  isSystem: false,
  isActive: true,
  retiredAt: null,
  permissions: [],
});

beforeEach(() => {
  authMock.permissions = ["tereo.admin"];
  authMock.axios.get.mockReset();
});

describe("GroupRolesModal", () => {
  it("keeps the roles disabled until the group's roles load, so a pick cannot drop the held ones", async () => {
    let load = () => {};
    authMock.axios.get.mockImplementation((url: string) =>
      url === "/v1/admin/groups/g1/roles"
        ? new Promise((resolve) => {
            load = () => resolve({ data: { data: [role("held", "Held")] } });
          })
        : Promise.resolve({
            data: {
              data: [role("held", "Held"), role("other", "Other")],
              hasMore: false,
              nextCursor: null,
            },
          })
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GroupRolesModal
          groupId="g1"
          organizational={false}
          show
          onClose={vi.fn()}
        />
      </QueryClientProvider>
    );

    const other = await screen.findByLabelText("Other");
    expect(other).toBeDisabled();
    await userEvent.click(other);
    expect(other).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save Roles" })).toBeDisabled();

    load();
    await waitFor(() => expect(other).toBeEnabled());
    expect(screen.getByLabelText("Held")).toBeChecked();
    await userEvent.click(other);
    expect(other).toBeChecked();
    expect(screen.getByLabelText("Held")).toBeChecked();
  });
});
