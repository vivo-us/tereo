import type { OAuthClient } from "@/features/auth-admin/api/oauth-clients/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RegenerateSecretButton from "./RegenerateSecretButton";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const client = {
  id: "c1",
  clientId: "web-app",
  clientType: "confidential",
  name: "Web App",
} as OAuthClient;

const open = async () => {
  const user = userEvent.setup();
  renderWithProviders(<RegenerateSecretButton client={client} />);
  await user.click(screen.getByRole("button", { name: "Regenerate Secret" }));
  return user;
};

beforeEach(() => {
  authMock.axios.post.mockReset();
  authMock.axios.post.mockResolvedValue({
    data: { ...client, clientSecret: "s3cret-value" },
  });
});

describe("RegenerateSecretButton", () => {
  it("leaves the current secret alone when cancelled", async () => {
    const user = await open();

    expect(screen.getByRole("dialog")).toHaveTextContent(
      "The current secret stops working immediately"
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(authMock.axios.post).not.toHaveBeenCalled();
  });

  it("shows the new secret once confirmed", async () => {
    const user = await open();

    await user.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(await screen.findByText("New Client Secret")).toBeVisible();
    expect(authMock.axios.post).toHaveBeenCalledExactlyOnceWith(
      "/v1/admin/clients/c1/regenerate-secret"
    );
  });
});
