import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { authMock } from "@/testing/authMock";
import { MemoryRouter } from "react-router";
import { InvitePage } from "./InvitePage";
import { AxiosError } from "axios";

const session = vi.hoisted(() => ({
  user: null as { email: string } | null,
  signOut: vi.fn(async () => {}),
}));
vi.mock("@/lib/auth", () => ({
  usePublicAxios: () => authMock.axios,
  useAxios: () => authMock.axios,
  useAuth: () => ({
    user: session.user,
    isSignedIn: session.user !== null,
    isLoading: false,
    signOut: session.signOut,
  }),
}));
const startLogin = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/auth/pkce", () => ({ startLogin }));

const details = {
  organization: { id: "o1", name: "Acme", slug: "acme" },
  role: "member",
  inviter: { name: "Grace" },
  email: "jane@customer.com",
  expiresAt: "2026-12-14T00:00:00Z",
  ssoOnly: false,
  emailed: true,
};

const failed = (status: number, error: string) =>
  new AxiosError(error, undefined, undefined, undefined, {
    status,
    data: { error },
  } as never);

const renderPage = (url = "/invite?token=tok") =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <InvitePage />
      </MemoryRouter>
    </QueryClientProvider>
  );

const script = (
  overrides: Partial<typeof details> = {},
  other: (path: string) => unknown = () => ({ data: undefined })
) =>
  authMock.axios.post.mockImplementation(async (path: string) => {
    if (path === "/v1/organization-invites/inspect")
      return { data: { ...details, ...overrides } };
    return other(path);
  });

beforeEach(() => {
  session.user = null;
  session.signOut.mockClear();
  startLogin.mockClear();
  authMock.axios.post.mockReset();
});

describe("InvitePage", () => {
  it("shows the organization, role and inviter", async () => {
    script();
    renderPage();
    expect(await screen.findByText(/Grace invited you to join/)).toBeVisible();
    expect(screen.getByText(/Acme/)).toBeVisible();
    expect(authMock.axios.post).toHaveBeenCalledWith(
      "/v1/organization-invites/inspect",
      { token: "tok" }
    );
  });

  it("reads a missing or dead link as no longer valid", async () => {
    authMock.axios.post.mockRejectedValue(failed(404, "invite_not_found"));
    renderPage();
    expect(await screen.findByText(/no longer valid/)).toBeVisible();
  });

  it("offers a way back to sign in from a dead link, with a softer alert", async () => {
    authMock.axios.post.mockRejectedValue(failed(404, "invite_not_found"));
    renderPage();

    expect(
      await screen.findByRole("button", { name: "Back to sign in" })
    ).toBeVisible();
    expect(screen.getByRole("alert")).toHaveClass("k-alert-warning");
  });

  it("offers Accept and Decline to the matching signed-in user", async () => {
    const user = userEvent.setup();
    session.user = { email: "Jane@Customer.com" };
    script({}, () => ({
      data: { organization: { id: "o1", name: "Acme" }, role: "member" },
    }));
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Accept" }));

    expect(authMock.axios.post).toHaveBeenCalledWith(
      "/v1/organization-invites/accept",
      { token: "tok" }
    );
    expect(await screen.findByText(/You joined Acme/)).toBeVisible();
  });

  it("declines from the link", async () => {
    const user = userEvent.setup();
    session.user = { email: "jane@customer.com" };
    script();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Decline" }));

    expect(authMock.axios.post).toHaveBeenCalledWith(
      "/v1/organization-invites/decline",
      { token: "tok" }
    );
    expect(await screen.findByText(/You declined the invite/)).toBeVisible();
  });

  it("tells someone signed in as another account, and offers sign out", async () => {
    const user = userEvent.setup();
    session.user = { email: "other@else.com" };
    script();
    renderPage();

    expect(
      await screen.findByText(/This invite is for jane@customer.com/)
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(session.signOut).toHaveBeenCalled();
  });

  it("offers a signed-out visitor sign in or a new account", async () => {
    const user = userEvent.setup();
    script();
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Sign in to accept" })
    );
    expect(startLogin).toHaveBeenCalledWith({}, "/invite?token=tok");
  });

  it("offers only sign in for a link no email carried, with no way to create an account", async () => {
    const user = userEvent.setup();
    script({ emailed: false });
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Sign in to accept" })
    );

    expect(startLogin).toHaveBeenCalledWith({}, "/invite?token=tok");
    expect(
      screen.queryByRole("button", { name: "Create an account" })
    ).toBeNull();
  });

  it("creates the account with a name and password", async () => {
    const user = userEvent.setup();
    script({}, () => ({
      data: { organization: { id: "o1", name: "Acme" }, role: "member" },
    }));
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Create an account" })
    );
    await user.type(screen.getByLabelText(/^Name/), "Jane Doe");
    await user.type(screen.getByLabelText(/^Password/), "Str0ng-pass-phrase");
    await user.click(
      screen.getByRole("button", { name: "Create account and join" })
    );

    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/organization-invites/accept",
        { token: "tok", name: "Jane Doe", password: "Str0ng-pass-phrase" }
      )
    );
    expect(await screen.findByText(/You joined Acme/)).toBeVisible();
  });

  const createAccountRefused = async (code: string) => {
    const user = userEvent.setup();
    script({}, () => {
      throw failed(409, code);
    });
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Create an account" })
    );
    await user.type(screen.getByLabelText(/^Name/), "Jane Doe");
    await user.type(screen.getByLabelText(/^Password/), "Str0ng-pass-phrase");
    await user.click(
      screen.getByRole("button", { name: "Create account and join" })
    );
  };

  it("turns user_exists into the sign-in prompt", async () => {
    await createAccountRefused("user_exists");
    expect(await screen.findByText(/already has an account/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Sign in to accept" })
    ).toBeVisible();
  });

  it("turns sso_only_domain into a provider sign-in prompt, not 'has an account'", async () => {
    await createAccountRefused("sso_only_domain");
    expect(
      await screen.findByText(/through its organization's sign-in provider/)
    ).toBeVisible();
    expect(screen.queryByText(/already has an account/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Sign in to accept" })
    ).toBeVisible();
  });

  it("sends an SSO-only domain through its provider, with no password form", async () => {
    script({ ssoOnly: true });
    renderPage();

    expect(
      await screen.findByText(/signs in through single sign-on/)
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Create an account" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Sign in to accept" })
    ).toBeVisible();
  });

  describe("when accepting is refused", () => {
    const acceptRefused = async (status: number, code: string) => {
      const user = userEvent.setup();
      session.user = { email: "jane@customer.com" };
      script({}, () => {
        throw failed(status, code);
      });
      renderPage();
      await user.click(await screen.findByRole("button", { name: "Accept" }));
      return await screen.findByRole("alert");
    };

    it.each([
      [
        "invite_not_pending",
        409,
        "This invite is no longer valid or has expired.",
      ],
      [
        "invite_for_other_account",
        403,
        "This invite is for a different account. Sign out and open the link again.",
      ],
      [
        "invite_requires_account",
        409,
        "This invite can only be accepted by signing in to an existing account.",
      ],
      [
        "rate_limited",
        429,
        "Too many attempts or the service is busy. Try again shortly.",
      ],
      [
        "unavailable",
        503,
        "Too many attempts or the service is busy. Try again shortly.",
      ],
    ])("says what %s means (%i)", async (code, status, text) => {
      const alert = await acceptRefused(status, code);
      expect(alert).toHaveTextContent(text);
      expect(alert).toHaveClass("k-alert-danger");
    });
  });

  describe("when inspecting is throttled or the service is down", () => {
    it.each([429, 503])(
      "offers Try again, not a dead link, on %i",
      async (status) => {
        const user = userEvent.setup();
        authMock.axios.post.mockRejectedValueOnce(failed(status, "busy"));
        authMock.axios.post.mockImplementation(async () => ({ data: details }));
        renderPage();

        expect(await screen.findByText(/Try again shortly/)).toBeVisible();
        expect(screen.queryByText(/no longer valid/)).toBeNull();

        await user.click(screen.getByRole("button", { name: "Try again" }));
        expect(
          await screen.findByText(/Grace invited you to join/)
        ).toBeVisible();
      }
    );
  });
});
