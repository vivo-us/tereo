import ArchiveRestoreOrganizationListButton from "@/features/auth-admin/components/organizations/buttons/ArchiveRestoreOrganizationListButton";
import ArchiveRestoreRoleListButton from "@/features/auth-admin/components/roles/buttons/ArchiveRestoreRoleListButton";
import RevokePermissionButton from "@/features/file-storage/components/permissions/buttons/RevokePermissionButton";
import DeleteClientListButton from "@/features/auth-admin/components/oauth-clients/buttons/DeleteClientListButton";
import ArchiveRestoreGroupButton from "@/features/auth-admin/components/groups/buttons/ArchiveRestoreGroupButton";
import SendPasswordLinkButton from "@/features/auth-admin/components/users/buttons/SendPasswordLinkButton";
import DeleteFolderButton from "@/features/file-storage/components/objects/buttons/DeleteFolderButton";
import DeleteObjectButton from "@/features/file-storage/components/objects/buttons/DeleteObjectButton";
import DeleteBucketButton from "@/features/file-storage/components/buckets/buttons/DeleteBucketButton";
import ShareFolderButton from "@/features/file-storage/components/shares/buttons/ShareFolderButton";
import ShareObjectButton from "@/features/file-storage/components/shares/buttons/ShareObjectButton";
import RevokeShareButton from "@/features/file-storage/components/shares/buttons/RevokeShareButton";
import EditObjectButton from "@/features/file-storage/components/objects/buttons/EditObjectButton";
import ExtendGuestButton from "@/features/auth-admin/components/users/buttons/ExtendGuestButton";
import { act, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InfiniteList } from "@/components/InfiniteList";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

/** Every field the buttons read, with the record's id in the identifying ones. */
const recordOf = (id: string) => ({
  id,
  key: id,
  name: id,
  displayName: id,
  email: id,
  userId: id,
  isActive: false,
  archivedAt: null,
});

type Row = ReturnType<typeof recordOf>;

const noop = () => {};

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
  DeleteBucketButton: {
    confirm: "Delete",
    element: (r) => <DeleteBucketButton bucket={r as never} onDelete={noop} />,
  },
  RevokePermissionButton: {
    confirm: "Revoke",
    element: (r) => (
      <RevokePermissionButton
        bucketName="b"
        permission={r as never}
        onRevoke={noop}
      />
    ),
  },
  DeleteObjectButton: {
    confirm: "Delete",
    element: (r) => (
      <DeleteObjectButton bucketName="b" object={r} onDelete={noop} />
    ),
  },
  RevokeShareButton: {
    confirm: "Revoke",
    element: (r) => <RevokeShareButton bucketName="b" share={r as never} />,
  },
  SendPasswordLinkButton: {
    confirm: "Create link",
    element: (r) => <SendPasswordLinkButton user={r as never} />,
  },
};

let setRow: (row: Row) => void;

const RowHost = ({ element }: { element: (row: Row) => ReactElement }) => {
  const [row, set] = useState(() => recordOf("opened"));
  useEffect(() => {
    setRow = set;
  }, []);
  return element(row);
};

/** Opens the row's dialog, then hands the row another record. */
const openThenShift = async (element: (row: Row) => ReactElement) => {
  const user = userEvent.setup();
  renderWithProviders(<RowHost element={element} />);
  await user.click(screen.getByRole("button"));
  const dialog = await screen.findByRole("dialog");
  act(() => setRow(recordOf("shifted")));
  return { user, dialog };
};

const requests = () =>
  JSON.stringify(
    [
      authMock.axios.get,
      authMock.axios.post,
      authMock.axios.patch,
      authMock.axios.put,
      authMock.axios.delete,
    ].flatMap((method) => method.mock.calls)
  );

beforeEach(() => {
  authMock.permissions = ["tereo.admin"];
  Object.values(authMock.axios).forEach((method) =>
    method.mockReset().mockResolvedValue({
      data: { url: "https://x.test", expiresAt: "2030-01-01T00:00:00.000Z" },
    })
  );
});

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

  it("DeleteFolderButton deletes the folder whose name was typed", async () => {
    const { user, dialog } = await openThenShift((r) => (
      <DeleteFolderButton
        bucketName="b"
        prefix={`${r.id}/`}
        label={r.id}
        onDelete={noop}
      />
    ));

    await user.type(within(dialog).getByRole("textbox"), "opened");
    await user.click(
      within(dialog).getByRole("button", { name: "Delete Folder" })
    );

    await waitFor(() => expect(requests()).toContain("opened/"));
    expect(requests()).not.toContain("shifted");
  });

  it.each([
    [
      "ShareObjectButton",
      (r: Row) => <ShareObjectButton bucketName="b" object={r} />,
    ],
    [
      "ShareFolderButton",
      (r: Row) => (
        <ShareFolderButton
          bucketName="b"
          prefix={`${r.id}/`}
          label={r.id}
          objectCount={1}
        />
      ),
    ],
  ])("%s keeps the item it shares", async (_name, element) => {
    const { dialog } = await openThenShift(element);

    expect(dialog).toHaveTextContent("opened");
    expect(dialog).not.toHaveTextContent("shifted");
  });

  it.each([
    [
      "EditObjectButton",
      (r: Row) => (
        <EditObjectButton
          bucketName="b"
          object={r}
          versioningEnabled={false}
          onUpdate={noop}
        />
      ),
    ],
    ["ExtendGuestButton", (r: Row) => <ExtendGuestButton user={r as never} />],
  ])("%s never loads the other record", async (_name, element) => {
    await openThenShift(element);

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
