import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ListEmpty } from ".";

describe("ListEmpty", () => {
  it("says what is missing, centred, without a button when nothing can be created", () => {
    render(<ListEmpty>No users found</ListEmpty>);

    expect(
      screen.getByText("No users found").closest(".k-empty-state")
    ).toHaveClass("k-empty-state-block");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers the create action when there is one", async () => {
    const onCreate = vi.fn();
    render(
      <ListEmpty onCreate={onCreate} createLabel="Create user">
        No users found
      </ListEmpty>
    );

    await userEvent.click(screen.getByRole("button", { name: "Create user" }));
    expect(onCreate).toHaveBeenCalledOnce();
  });
});
