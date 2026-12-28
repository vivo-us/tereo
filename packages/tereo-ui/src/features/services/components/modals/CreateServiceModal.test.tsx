import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/testing/render";
import CreateServiceModal from "./CreateServiceModal";
import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

beforeEach(() => {
  authMock.axios.post.mockReset();
});

describe("CreateServiceModal", () => {
  it("keeps the secret through Escape and Cancel, during the request and after", async () => {
    const user = userEvent.setup();
    let answer: (res: unknown) => void = () => {};
    authMock.axios.post.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const onClose = vi.fn();
    renderWithProviders(<CreateServiceModal show onClose={onClose} />);

    await user.type(screen.getByLabelText(/^Name\b/), "Billing");
    await user.click(screen.getByRole("button", { name: "Add Service" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    answer({
      data: {
        id: "s1",
        name: "Billing",
        credentials: { clientId: "cid-1", clientSecret: "s3cret-value" },
      },
    });

    const saved = await screen.findByRole("button", {
      name: "I have saved these credentials",
    });
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await user.click(saved);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
