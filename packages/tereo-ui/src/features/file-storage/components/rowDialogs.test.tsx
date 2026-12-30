import RevokePermissionButton from "@/features/file-storage/components/permissions/buttons/RevokePermissionButton";
import DeleteFolderButton from "@/features/file-storage/components/objects/buttons/DeleteFolderButton";
import DeleteObjectButton from "@/features/file-storage/components/objects/buttons/DeleteObjectButton";
import DeleteBucketButton from "@/features/file-storage/components/buckets/buttons/DeleteBucketButton";
import ShareFolderButton from "@/features/file-storage/components/shares/buttons/ShareFolderButton";
import ShareObjectButton from "@/features/file-storage/components/shares/buttons/ShareObjectButton";
import RevokeShareButton from "@/features/file-storage/components/shares/buttons/RevokeShareButton";
import EditObjectButton from "@/features/file-storage/components/objects/buttons/EditObjectButton";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import {
  allowEverything,
  noop,
  openThenShift,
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

  it("EditObjectButton never loads the other record", async () => {
    await openThenShift((r) => (
      <EditObjectButton
        bucketName="b"
        object={r}
        versioningEnabled={false}
        onUpdate={noop}
      />
    ));

    await waitFor(() => expect(requests()).toContain("opened"));
    expect(requests()).not.toContain("shifted");
  });
});
