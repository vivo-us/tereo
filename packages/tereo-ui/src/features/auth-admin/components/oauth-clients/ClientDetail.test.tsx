import type { OAuthClient } from "@/features/auth-admin/api/oauth-clients/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { render, screen } from "@testing-library/react";
import { ClientDetail } from "./ClientDetail";
import { authMock } from "@/testing/authMock";

vi.mock("@/lib/auth", async () => ({
  ...(await import("@/testing/authMock")).mockAuthModule(),
  useAuth: () => ({ hasPermission: () => true, user: { sub: "u1" } }),
}));

const client: OAuthClient = {
  id: "c1",
  clientId: "web-app",
  clientType: "confidential",
  name: "Web App",
  redirectUris: [],
  postLogoutRedirectUris: [],
  scopes: [],
  grantTypes: ["authorization_code"],
  audience: ["billing"],
  trustedCoreScopes: [],
  consentRequired: false,
  liveEvents: false,
  wildcardRedirectUris: false,
  provisioned: false,
  unprovisionedAt: null,
  ownerId: "u1",
  service: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
};

const renderDetail = (data: OAuthClient) => {
  authMock.axios.get.mockResolvedValue({ data });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/clients/c1"]}>
        <Routes>
          <Route path="/clients/:clientId" element={<ClientDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

beforeEach(() => authMock.axios.get.mockReset());

describe("ClientDetail", () => {
  it("shows the audience and that users are not asked to approve", async () => {
    renderDetail(client);

    expect(await screen.findByText("billing")).toBeInTheDocument();
    expect(screen.getByText("User approval")).toBeInTheDocument();
    expect(screen.getByText("Not asked")).toBeInTheDocument();
  });

  it("shows the core scopes the client is trusted with", async () => {
    renderDetail({ ...client, trustedCoreScopes: ["core:events"] });

    expect(await screen.findByText("Trusted core scopes")).toBeVisible();
    expect(screen.getByText("core:events")).toBeVisible();
  });

  it("shows that users are asked to approve", async () => {
    renderDetail({ ...client, consentRequired: true });

    expect(await screen.findByText("Asked")).toBeInTheDocument();
  });

  it("omits the consent row for core's own login client", async () => {
    renderDetail({ ...client, clientId: "tereo-ui" });

    await screen.findByText("Client Details");
    expect(screen.queryByText("User approval")).not.toBeInTheDocument();
  });

  it("offers edit, regenerate and delete on a hand-made client", async () => {
    renderDetail(client);

    await screen.findByText("Client Details");
    expect(screen.getByTitle("Edit")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /regenerate/i })
    ).toBeInTheDocument();
    expect(screen.getByTitle("Delete")).toBeInTheDocument();
    expect(
      screen.queryByText("Managed by provisioning")
    ).not.toBeInTheDocument();
  });

  it("badges a provisioned client and hides every change", async () => {
    renderDetail({ ...client, provisioned: true });

    expect(await screen.findByText("Managed by provisioning")).toBeVisible();
    expect(screen.queryByTitle("Edit")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /regenerate/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByTitle("Delete")).not.toBeInTheDocument();
  });

  it("shows whether live updates are on", async () => {
    renderDetail({ ...client, liveEvents: true });

    expect(await screen.findByText("Live updates")).toBeVisible();
    expect(screen.getByText("On")).toBeVisible();
  });

  it("shows live updates off", async () => {
    renderDetail(client);

    expect(await screen.findByText("Live updates")).toBeVisible();
    expect(screen.getByText("Off")).toBeVisible();
  });

  it("shows whether wildcard redirect URIs are allowed", async () => {
    renderDetail({ ...client, wildcardRedirectUris: true });

    expect(await screen.findByText("Wildcard redirect URIs")).toBeVisible();
    expect(screen.getByText("Allowed")).toBeVisible();
  });

  it("shows wildcard redirect URIs read-only on a provisioned client", async () => {
    renderDetail({ ...client, provisioned: true, wildcardRedirectUris: true });

    expect(await screen.findByText("Wildcard redirect URIs")).toBeVisible();
    expect(screen.getByText("Allowed")).toBeVisible();
    expect(screen.queryByTitle("Edit")).not.toBeInTheDocument();
  });

  it("shows wildcard redirect URIs as not allowed when the value is missing", async () => {
    renderDetail({
      ...client,
      wildcardRedirectUris: undefined,
    } as unknown as OAuthClient);

    expect(await screen.findByText("Wildcard redirect URIs")).toBeVisible();
    expect(screen.getByText("Not allowed")).toBeVisible();
  });

  it("shows live updates read-only on a provisioned client", async () => {
    renderDetail({ ...client, provisioned: true, liveEvents: true });

    expect(await screen.findByText("Live updates")).toBeVisible();
    expect(screen.getByText("On")).toBeVisible();
    expect(screen.queryByTitle("Edit")).not.toBeInTheDocument();
  });

  it("offers Branding as a button, beside the other controls", async () => {
    renderDetail(client);

    const branding = await screen.findByRole("button", { name: "Branding" });
    expect(branding).toHaveClass("k-button-secondary");
    expect(screen.queryByRole("link", { name: "Branding" })).toBeNull();
  });
});
