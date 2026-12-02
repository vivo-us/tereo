import type { Share } from "@/features/file-storage/api/shares/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock, sentIfMatch } from "@/testing/authMock";
import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import EditShareModal from "./EditShareModal";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const row = {
  id: "s1",
  token: null,
  url: "https://core.test/s/abc",
  urlFilename: null,
  hasPassword: false,
  expiresAt: null,
  maxDownloads: null,
  downloadCount: 0,
  note: "from the list",
} as Share;

describe("EditShareModal", () => {
  beforeEach(() => {
    authMock.axios.get.mockReset();
    authMock.axios.patch.mockReset();
    // The bucket's ETag differs from the share's: only the share's may be sent.
    authMock.axios.get.mockImplementation(async (url: string) => {
      if (url === "/buckets/b") {
        return { data: { name: "b" }, headers: { etag: '"bucket"' } };
      }
      if (url === "/buckets/b/shares/by-id/s1") {
        return {
          data: { ...row, note: "as read" },
          headers: { etag: '"share-v1"' },
        };
      }
      throw new Error(`unexpected GET ${url}`);
    });
    authMock.axios.patch.mockResolvedValue({ data: row });
  });

  it("loads the share a list row names and sends that share's own ETag", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <EditShareModal bucketName="b" share={row} show onClose={() => {}} />
    );

    // The form shows the share as read, not the list's row.
    const note = await screen.findByDisplayValue("as read");
    expect(authMock.axios.get).toHaveBeenCalledWith(
      "/buckets/b/shares/by-id/s1"
    );
    await user.clear(note);
    await user.type(note, "changed");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(authMock.axios.patch).toHaveBeenCalledWith(
        "/buckets/b/shares/by-id/s1",
        { note: "changed" },
        sentIfMatch('"share-v1"')
      )
    );
    expect(authMock.axios.get).not.toHaveBeenCalledWith("/buckets/b");
  });

  it("keeps the form disabled until the share loads, so the reset cannot overwrite typing", async () => {
    const user = userEvent.setup();
    let load = () => {};
    authMock.axios.get.mockImplementation(
      () =>
        new Promise((resolve) => {
          load = () => resolve({ data: { ...row, note: "as read" } });
        })
    );
    renderWithProviders(
      <EditShareModal bucketName="b" share={row} show onClose={() => {}} />
    );

    const note = screen.getByLabelText("Note (admin only)");
    expect(note).toBeDisabled();
    await user.type(note, "lost");
    expect(note).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    load();
    expect(await screen.findByDisplayValue("as read")).toBeEnabled();
    await user.type(note, ", edited");
    expect(note).toHaveValue("as read, edited");
  });
});
