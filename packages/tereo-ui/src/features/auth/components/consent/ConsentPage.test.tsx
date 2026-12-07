import type { ConsentScope } from "@/features/auth/api/consent/useConsentDetails";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { ConsentPage } from "./ConsentPage";

let scopes: ConsentScope[] = [];

vi.mock("@/features/auth/api/consent/useConsentDetails", () => ({
  default: () => ({
    data: {
      sessionToken: "s",
      clientName: "Acme",
      clientId: "acme",
      scopes,
      user: { email: "a@acme.test", name: "Ada" },
    },
    isLoading: false,
    error: null,
  }),
}));
vi.mock("@/features/auth/api/consent/useSubmitConsent", () => ({
  default: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/branding", () => ({
  BrandedAuthPage: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const renderPage = (list: ConsentScope[]) => {
  scopes = list;
  return render(
    <MemoryRouter initialEntries={["/consent?session=s"]}>
      <ConsentPage />
    </MemoryRouter>
  );
};

describe("ConsentPage", () => {
  it("says what the app can see when the client asked for no scopes", () => {
    renderPage([]);
    expect(
      screen.getByText(
        "This application will be able to see your basic account information."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText("This application will be able to:")
    ).not.toBeInTheDocument();
  });

  it("sets the fallback text without its own margin, so the column's gap is the only space", () => {
    renderPage([]);
    expect(screen.getByText(/see your basic account information/)).toHaveClass(
      "t-flush-text"
    );
  });

  it("lists the scopes when there are some", () => {
    renderPage([{ name: "email", description: null }]);
    expect(
      screen.getByText("This application will be able to:")
    ).toBeInTheDocument();
    expect(screen.getByText("Email Address")).toBeInTheDocument();
    expect(
      screen.queryByText(/see your basic account information/)
    ).not.toBeInTheDocument();
  });
});
