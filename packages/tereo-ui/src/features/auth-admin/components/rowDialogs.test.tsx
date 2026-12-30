import ArchiveRestoreOrganizationListButton from "@/features/auth-admin/components/organizations/buttons/ArchiveRestoreOrganizationListButton";
import ArchiveRestoreRoleListButton from "@/features/auth-admin/components/roles/buttons/ArchiveRestoreRoleListButton";
import DeleteClientListButton from "@/features/auth-admin/components/oauth-clients/buttons/DeleteClientListButton";
import ArchiveRestoreGroupButton from "@/features/auth-admin/components/groups/buttons/ArchiveRestoreGroupButton";
import SendPasswordLinkButton from "@/features/auth-admin/components/users/buttons/SendPasswordLinkButton";
import ExtendGuestButton from "@/features/auth-admin/components/users/buttons/ExtendGuestButton";
import { act, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InfiniteList } from "@/components/InfiniteList";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import {
  allowEverything,
  noop,
  openThenShift,
  recordOf,
  requests,
  type Row,
} from "@/testing/rowDialogs";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const buttons: Record<
  string,
  { confirm: string; element: (row: Row) => ReactElement }
> = {
  DeleteClientListButton: {
    confirm: "Delete",
    element: (r) => <DeleteClientListButton client={r as never} />,
  },
  ArchiveRestoreOrganizationListButton: {
    confirm: "Archive",
    element: (r) => (
      <ArchiveRestoreOrganizationListButton organization={r as never} />
    ),
  },
  ArchiveRestoreRoleListButton: {
    confirm: "Archive",
    element: (r) => <ArchiveRestoreRoleListButton role={r as never} />,
  },
  ArchiveRestoreGroupButton: {
    confirm: "Archive",
    element: (r) => <ArchiveRestoreGroupButton group={r as never} />,
  },
  SendPasswordLinkButton: {
    confirm: "Create link",
    element: (r) => <SendPasswordLinkButton user={r as never} />,
  },
};

beforeEach(allowEverything);

describe("a row's dialog, when the list reloads under it", () => {
  it.each(Object.entries(buttons))(
    "%s acts on the record it was opened for",
    async (_name, { element, confirm }) => {
      const { user, dialog } = await openThenShift(element);

      await user.click(within(dialog).getByRole("button", { name: confirm }));

      await waitFor(() => expect(requests()).toContain("opened"));
      expect(requests()).not.toContain("shifted");
    }
  );

  it("ExtendGuestButton never loads the other record", async () => {
    await openThenShift((r) => <ExtendGuestButton user={r as never} />);

    await waitFor(() => expect(requests()).toContain("opened"));
    expect(requests()).not.toContain("shifted");
  });

  it("follows the row again once the dialog closes", async () => {
    const { user, dialog } = await openThenShift(
      buttons.DeleteClientListButton.element
    );
    expect(dialog).toHaveTextContent('"opened"');

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Delete" }));

    expect(await screen.findByRole("dialog")).toHaveTextContent('"shifted"');
  });

  it("holds in a list that gains a row above", async () => {
    const user = userEvent.setup();
    let setRows: (rows: Row[]) => void = noop;
    const List = () => {
      const [rows, set] = useState([recordOf("opened")]);
      useEffect(() => {
        setRows = set;
      }, []);
      return (
        <InfiniteList<Row>
          menu={{ title: "Clients" }}
          data={rows}
          hasMore={false}
          isLoading={false}
          onQueryChange={noop}
          onReload={noop}
          columns={[
            {
              title: "Actions",
              cellElement: buttons.DeleteClientListButton.element,
            },
          ]}
        />
      );
    };
    renderWithProviders(<List />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    act(() => setRows([recordOf("new"), recordOf("opened")]));

    expect(await screen.findByRole("dialog")).toHaveTextContent('"opened"');
  });
});
