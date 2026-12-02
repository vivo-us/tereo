import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Share } from "@/features/file-storage/api/shares/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";
import EditShareModal from "./EditShareModal";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const share = {
  id: "s1",
  url: null,
  status: "active",
  hasPassword: false,
  downloadCount: 0,
  maxDownloads: null,
  expiresAt: null,
  urlFilename: null,
  note: null,
} as unknown as Share;

beforeEach(() => {
  authMock.axios.get.mockReset();
});

describe("EditShareModal", () => {
  it("keeps the form disabled until the share loads, so the reset cannot overwrite typing", async () => {
    let load = () => {};
    authMock.axios.get.mockImplementation(
      () =>
        new Promise((resolve) => {
          load = () => resolve({ data: { ...share, note: "as read" } });
        })
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <EditShareModal bucketName="b" share={share} show onClose={vi.fn()} />
      </QueryClientProvider>
    );

    const note = screen.getByLabelText("Note (admin only)");
    expect(note).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    load();
    expect(await screen.findByDisplayValue("as read")).toBeEnabled();
    await userEvent.type(note, ", edited");
    expect(note).toHaveValue("as read, edited");
  });
});
