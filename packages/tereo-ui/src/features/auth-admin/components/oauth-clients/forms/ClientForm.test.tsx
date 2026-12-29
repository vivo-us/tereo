import type { OAuthClient } from "@/features/auth-admin/api/oauth-clients/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/testing/render";
import { CORE_SERVICE_ID } from "@/lib/coreService";
import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { authMock } from "@/testing/authMock";
import { ClientForm } from "./ClientForm";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const services = [
  { id: CORE_SERVICE_ID, slug: "core", name: "Core", namespace: "core" },
  { id: "s1", slug: "billing", name: "Billing", namespace: "billing" },
  { id: "s2", slug: "crm", name: "CRM", namespace: "crm" },
];

const stored: OAuthClient = {
  id: "c1",
  clientId: "web-app",
  clientType: "confidential",
  name: "Web App",
  redirectUris: ["https://app.example.com/cb"],
  postLogoutRedirectUris: [],
  scopes: ["openid"],
  grantTypes: ["authorization_code", "refresh_token"],
  audience: [],
  trustedCoreScopes: [],
  consentRequired: true,
  liveEvents: false,
  wildcardRedirectUris: false,
  provisioned: false,
  unprovisionedAt: null,
  ownerId: "u1",
  service: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};

const renderForm = (client?: OAuthClient) => {
  const onSubmit = vi.fn();
  renderWithProviders(
    <>
      <ClientForm formId="f" client={client} onSubmit={onSubmit} />
      <button type="submit" form="f">
        Save
      </button>
    </>
  );
  return onSubmit;
};

beforeEach(() => {
  authMock.permissions = ["tereo.services.read", "tereo.services.access.write"];
  authMock.axios.get.mockReset();
  authMock.axios.get.mockResolvedValue({
    data: { data: services, hasMore: false, nextCursor: null },
  });
});

describe("ClientForm audience and consent", () => {
  it("creates with consent required and an empty audience by default", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm();

    expect(
      screen.getByLabelText("Ask users to approve this app")
    ).toBeChecked();
    await user.type(screen.getByLabelText(/^Name/), "New App");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      consentRequired: true,
      audience: [],
    });
  });

  it("submits the chosen audience and a cleared consent box", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm();

    await user.type(screen.getByLabelText(/^Name/), "New App");
    await user.click(screen.getByLabelText("Ask users to approve this app"));
    await screen.findByText("Audience");
    await user.click(screen.getByText(/^Services this client/));
    expect(screen.queryByText("Core")).not.toBeInTheDocument();
    await user.click(await screen.findByText("Billing"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      consentRequired: false,
      audience: ["billing"],
    });
  });

  it("hides the audience control without tereo.services.access.write", () => {
    authMock.permissions = ["tereo.services.read"];
    renderForm();

    expect(screen.queryByText("Audience")).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("Ask users to approve this app")
    ).toBeInTheDocument();
  });

  it("hides the audience control and sends none with approve but not read", async () => {
    authMock.permissions = ["tereo.services.access.write"];
    const user = userEvent.setup();
    const onSubmit = renderForm();

    expect(screen.queryByText("Audience")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Name/), "New App");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("audience");
  });

  it("sends no audience on edit with approve but not read", async () => {
    authMock.permissions = ["tereo.services.access.write"];
    const user = userEvent.setup();
    const onSubmit = renderForm({ ...stored, audience: ["billing"] });

    await user.click(screen.getByLabelText("Ask users to approve this app"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit.mock.calls[0][0]).toEqual({ consentRequired: false });
  });

  it("sends only the consent change when editing", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm(stored);

    await user.click(screen.getByLabelText("Ask users to approve this app"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toEqual({ consentRequired: false });
  });

  it("hides both controls for core's own login client", () => {
    renderForm({ ...stored, clientId: "tereo-ui" });

    expect(screen.queryByText("Audience")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Ask users to approve this app")
    ).not.toBeInTheDocument();
  });
});

describe("ClientForm live updates", () => {
  it("is off by default and sent on create", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm();

    expect(screen.getByLabelText("Live updates")).not.toBeChecked();
    expect(
      screen.getByText(
        "Users signed in through this client can receive live permission and session updates from core."
      )
    ).toBeVisible();
    await user.type(screen.getByLabelText(/^Name/), "New App");
    await user.click(screen.getByLabelText("Live updates"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toMatchObject({ liveEvents: true });
  });

  it("sends liveEvents false on create when left off", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm();

    await user.type(screen.getByLabelText(/^Name/), "New App");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toMatchObject({ liveEvents: false });
  });

  it("sends only the change when editing", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm(stored);

    await user.click(screen.getByLabelText("Live updates"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toEqual({ liveEvents: true });
  });

  it("shows the stored value when editing", () => {
    renderForm({ ...stored, liveEvents: true });

    expect(screen.getByLabelText("Live updates")).toBeChecked();
  });
});

describe("ClientForm wildcard redirect URIs", () => {
  it("sends wildcardRedirectUris on create, off by default", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm();

    expect(screen.getByLabelText("Wildcard redirect URIs")).not.toBeChecked();
    await user.type(screen.getByLabelText(/^Name/), "Preview App");
    await user.click(screen.getByLabelText("Wildcard redirect URIs"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      wildcardRedirectUris: true,
    });
  });

  it("sends only the change when editing", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm({ ...stored, wildcardRedirectUris: true });

    expect(screen.getByLabelText("Wildcard redirect URIs")).toBeChecked();
    await user.click(screen.getByLabelText("Wildcard redirect URIs"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toEqual({ wildcardRedirectUris: false });
  });

  it("hides the control for core's own login client", () => {
    renderForm({ ...stored, clientId: "tereo-ui" });

    expect(
      screen.queryByLabelText("Wildcard redirect URIs")
    ).not.toBeInTheDocument();
  });

  it("reads a missing value as off and sends nothing for it", async () => {
    const user = userEvent.setup();
    const onSubmit = renderForm({
      ...stored,
      wildcardRedirectUris: undefined,
    } as unknown as OAuthClient);

    expect(screen.getByLabelText("Wildcard redirect URIs")).not.toBeChecked();
    await user.click(screen.getByLabelText("Ask users to approve this app"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0][0]).toEqual({ consentRequired: false });
  });
});
