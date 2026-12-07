import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { SetupPage } from "./SetupPage";

vi.mock("@/features/setup/api/useSetupStatus", () => ({
  default: () => ({ data: { setupComplete: false }, isLoading: false }),
  SETUP_STATUS_KEY: ["setup-status"],
}));
vi.mock("@/features/setup/api/useCompleteSetup", () => ({
  default: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/login/LoginButton", () => ({ default: () => null }));

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SetupPage />
      </MemoryRouter>
    </QueryClientProvider>
  );

describe("SetupPage", () => {
  it("says what is wrong beside each empty field, not by colour alone", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: "Complete Setup" }));

    expect(screen.getByText("Enter the setup token")).toBeVisible();
    expect(screen.getAllByText("Enter a name")).toHaveLength(1);
    expect(screen.getByText("Enter an email address")).toBeVisible();
    expect(screen.getByText("Enter a password")).toBeVisible();
    expect(screen.getByText("Confirm the password")).toBeVisible();
    expect(screen.getByText("Enter an organization name")).toBeVisible();
    expect(screen.getByText("Enter a slug")).toBeVisible();
    expect(screen.getByText("Enter a code")).toBeVisible();
  });

  it("clears a field's message once it is filled", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Complete Setup" }));

    await user.type(screen.getByLabelText(/Token/), "ABCD");

    expect(screen.queryByText("Enter the setup token")).toBeNull();
  });

  it("shows no messages before the first submit", () => {
    renderPage();
    expect(screen.queryByText("Enter the setup token")).toBeNull();
  });

  it("says where the token is without assuming a deployment", () => {
    renderPage();

    const hint = screen.getByText(/Core prints it in its logs/);
    expect(hint).toHaveTextContent("docker compose logs core");
    expect(hint).toHaveTextContent("kubectl logs");
    expect(hint).not.toHaveTextContent("grep");
  });

  it("groups the fields under headings, not in boxes within the card", () => {
    renderPage();

    for (const name of ["Setup token", "First admin", "Organization"]) {
      expect(screen.getByRole("heading", { name })).toBeVisible();
    }
    expect(document.querySelector(".k-bordered-section")).toBeNull();
  });
});
