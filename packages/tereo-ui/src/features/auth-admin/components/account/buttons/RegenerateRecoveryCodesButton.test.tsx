import RegenerateRecoveryCodesButton from "./RegenerateRecoveryCodesButton";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

beforeEach(() => {
  authMock.axios.get.mockReset();
  authMock.axios.get.mockResolvedValue({
    data: { id: "u1", totp: { enabled: true, recoveryCodesRemaining: 2 } },
  });
  authMock.axios.post.mockReset();
  authMock.axios.post.mockResolvedValue({
    data: { recoveryCodes: ["AAAA-1111", "BBBB-2222"], message: "ok" },
  });
});

describe("RegenerateRecoveryCodesButton", () => {
  it("keeps the new codes on screen until Done", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RegenerateRecoveryCodesButton />);

    await user.click(
      await screen.findByRole("button", { name: "Regenerate Recovery Codes" })
    );
    await user.type(screen.getByLabelText("Authenticator Code"), "123456");
    await user.click(
      screen.getByRole("button", { name: "Generate New Codes" })
    );
    expect(await screen.findByText("AAAA-1111")).toBeVisible();

    await user.keyboard("{Escape}");
    expect(screen.getByText("AAAA-1111")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText("AAAA-1111")).toBeNull());
  });
});
