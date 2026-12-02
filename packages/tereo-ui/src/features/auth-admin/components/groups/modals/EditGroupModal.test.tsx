import type { Group } from "@/features/auth-admin/api/groups/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock, sentIfMatch } from "@/testing/authMock";
import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import { STALE_WRITE_MESSAGE } from "@/lib/etag";
import EditGroupModal from "./EditGroupModal";
import { AxiosError } from "axios";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const base = {
  id: "g1",
  organizationId: null,
  slug: "support",
  name: "Support",
  description: null,
  managedBy: null,
} as Group;

/** Someone else's save, between this admin's read and theirs. */
const theirs = { ...base, name: "Support Team", description: "Theirs" };

const preconditionFailed = () =>
  new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 412,
    data: { error: "precondition_failed" },
  } as never);

describe("EditGroupModal", () => {
  let current: { data: Group; etag: string };

  beforeEach(() => {
    current = { data: base, etag: '"v1"' };
    authMock.axios.get.mockReset();
    authMock.axios.patch.mockReset();
    authMock.axios.get.mockImplementation(async (url: string) => {
      if (url !== "/v1/admin/groups/g1") throw new Error(`unexpected ${url}`);
      return { data: current.data, headers: { etag: current.etag } };
    });
  });

  it("on a 412 says so, reloads the form, and a second save sends the reloaded values", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <EditGroupModal group={base} show onClose={() => {}} />
    );

    const description = await screen.findByLabelText("Description");
    await user.type(description, "Mine");
    current = { data: theirs, etag: '"v2"' };
    authMock.axios.patch.mockRejectedValueOnce(preconditionFailed());
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(authMock.axios.patch).toHaveBeenLastCalledWith(
      "/v1/admin/groups/g1",
      { description: "Mine" },
      sentIfMatch('"v1"')
    );
    expect(await screen.findByText(STALE_WRITE_MESSAGE)).toBeVisible();
    // The other admin's version replaces the stale baseline and the edit.
    await waitFor(() =>
      expect(screen.getByLabelText(/^Name/)).toHaveValue("Support Team")
    );
    expect(screen.getByLabelText("Description")).toHaveValue("Theirs");

    authMock.axios.patch.mockResolvedValueOnce({ data: theirs });
    const slug = screen.getByLabelText(/^Slug/);
    await user.clear(slug);
    await user.type(slug, "support-team");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(authMock.axios.patch).toHaveBeenLastCalledWith(
        "/v1/admin/groups/g1",
        { slug: "support-team" },
        sentIfMatch('"v2"')
      )
    );
  });
});
