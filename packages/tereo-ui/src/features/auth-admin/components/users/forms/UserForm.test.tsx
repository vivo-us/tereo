import { renderWithProviders } from "@/testing/render";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { UserForm } from "./UserForm";

describe("UserForm", () => {
  it("creates a user without a userType, which core refuses", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(
      <>
        <UserForm formId="f" onSubmit={onSubmit} />
        <button type="submit" form="f">
          Save
        </button>
      </>
    );
    await user.type(screen.getByLabelText(/^Email/), "a@example.com");
    await user.type(screen.getByLabelText(/^Name/), "Ada");

    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const body = onSubmit.mock.calls[0][0];
    expect(body).not.toHaveProperty("userType");
    expect(body).toMatchObject({ email: "a@example.com", name: "Ada" });
  });
});
