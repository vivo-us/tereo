import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Bucket } from "@/features/file-storage/api/buckets/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EditBucketButton from "./EditBucketButton";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const bucket = {
  name: "b",
  description: "from the list",
  policy: "private",
  versioningEnabled: false,
  autoThumbnails: false,
  rateLimitConfig: null,
  serviceId: null,
} as unknown as Bucket;

beforeEach(() => {
  authMock.permissions = ["tereo.admin"];
  authMock.axios.get.mockReset();
});

describe("EditBucketButton", () => {
  it("keeps the form disabled until the bucket loads, so the reset cannot overwrite typing", async () => {
    let load = () => {};
    authMock.axios.get.mockImplementation(
      () =>
        new Promise((resolve) => {
          load = () => resolve({ data: { ...bucket, description: "as read" } });
        })
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <EditBucketButton bucket={bucket} onUpdate={vi.fn()} />
      </QueryClientProvider>
    );

    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const description = screen.getByLabelText("Description");
    expect(description).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    load();
    expect(await screen.findByDisplayValue("as read")).toBeEnabled();
    await userEvent.type(description, ", edited");
    expect(description).toHaveValue("as read, edited");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});
