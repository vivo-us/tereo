import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Bucket } from "@/features/file-storage/api/buckets/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";
import CorsTab from "./CorsTab";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const bucket = { name: "b", corsConfig: null } as unknown as Bucket;

beforeEach(() => {
  authMock.permissions = ["tereo.admin"];
  authMock.axios.get.mockReset();
});

describe("CorsTab", () => {
  it("keeps the form disabled until the bucket loads, so the reset cannot overwrite typing", async () => {
    let load = () => {};
    authMock.axios.get.mockImplementation(
      () =>
        new Promise((resolve) => {
          load = () =>
            resolve({
              data: {
                ...bucket,
                corsConfig: {
                  allowedOrigins: ["https://a.example"],
                  allowedMethods: ["GET"],
                  allowedHeaders: [],
                  exposedHeaders: [],
                  maxAgeSeconds: 600,
                  allowCredentials: false,
                },
              },
            });
        })
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CorsTab bucket={bucket} canWrite />
      </QueryClientProvider>
    );

    const origins = screen.getByLabelText("Allowed origins");
    expect(origins).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Save CORS config" })
    ).toBeDisabled();

    load();
    expect(await screen.findByDisplayValue("https://a.example")).toBeEnabled();
    await userEvent.type(origins, ", https://b.example");
    expect(origins).toHaveValue("https://a.example, https://b.example");
  });
});
