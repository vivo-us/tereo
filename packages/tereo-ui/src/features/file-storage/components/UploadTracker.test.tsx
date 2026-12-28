import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import { UploadTracker } from "./UploadTracker";
import { authMock } from "@/testing/authMock";
import { AxiosError } from "axios";
import {
  UploadTrackerProvider,
  useUploadTracker,
} from "@/features/file-storage/hooks/useUploadTracker";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

/** Keys the bucket already holds: core refuses them to `If-None-Match: *`. */
let held: Set<string>;

const Upload = ({ names }: { names: string[] }) => {
  const { enqueueUploads } = useUploadTracker();
  return (
    <button
      onClick={() =>
        enqueueUploads(
          names.map((name) => ({
            file: new File(["x"], name),
            bucketName: "b",
            objectKey: name,
          }))
        )
      }
    >
      Start
    </button>
  );
};

const upload = async (...names: string[]) => {
  const user = userEvent.setup();
  renderWithProviders(
    <UploadTrackerProvider>
      <Upload names={names} />
      <UploadTracker />
    </UploadTrackerProvider>
  );
  await user.click(screen.getByRole("button", { name: "Start" }));
  return user;
};

const sentPreconditions = () =>
  authMock.axios.put.mock.calls.map(
    ([, , config]) => config.headers["If-None-Match"] as string | undefined
  );

beforeEach(() => {
  held = new Set();
  authMock.axios.put.mockReset();
  authMock.axios.put.mockImplementation(
    async (
      url: string,
      _body: unknown,
      config: { headers: Record<string, string> }
    ) => {
      const key = url.split("/").at(-1)!;
      if (held.has(key) && config.headers["If-None-Match"] === "*") {
        throw new AxiosError("x", undefined, undefined, undefined, {
          status: 412,
          data: { error: "precondition_failed" },
        } as never);
      }
      return { data: { id: key } };
    }
  );
});

describe("UploadTracker", () => {
  it("uploads a new file without asking", async () => {
    await upload("new.txt");

    expect(await screen.findByText("Uploaded 1 file")).toBeVisible();
    expect(sentPreconditions()).toEqual(["*"]);
  });

  it("replaces an existing file only when told to", async () => {
    held.add("a.txt");
    const user = await upload("a.txt");

    const replace = await screen.findByRole("button", {
      name: "Replace a.txt",
    });
    expect(screen.getByText("1 not uploaded")).toBeVisible();
    expect(sentPreconditions()).toEqual(["*"]);

    await user.click(replace);
    expect(await screen.findByText("Uploaded 1 file")).toBeVisible();
    expect(sentPreconditions()).toEqual(["*", undefined]);
  });

  it("leaves the existing file alone when skipped", async () => {
    held.add("a.txt");
    const user = await upload("a.txt", "new.txt");

    await user.click(await screen.findByRole("button", { name: "Skip a.txt" }));
    await waitFor(() =>
      expect(screen.getByText("Uploaded 1 file")).toBeVisible()
    );
    expect(sentPreconditions()).toEqual(["*", "*"]);
  });

  it("replaces every existing file at once", async () => {
    held.add("a.txt").add("b.txt");
    const user = await upload("a.txt", "b.txt", "new.txt");

    await user.click(
      await screen.findByRole("button", { name: "Replace all" })
    );
    expect(await screen.findByText("Uploaded 3 files")).toBeVisible();
    expect(sentPreconditions()).toEqual(["*", "*", "*", undefined, undefined]);
  });
});
