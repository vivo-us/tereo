import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RootLayout } from "./layouts/RootLayout";
import { NotFoundPage } from "./NotFoundPage";

const auth = vi.hoisted(() => ({ user: null as unknown, isLoading: false }));

vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));
vi.mock("@/components/branding/useConsoleBranding", () => ({
  useConsoleBranding: () => ({ appName: undefined }),
}));
vi.mock("@/components/login/LoginButton", () => ({
  default: () => <button>Sign in to Tereo</button>,
}));
vi.mock("./layouts/TopBar", () => ({ TopBar: () => <nav>Top bar</nav> }));

const mount = (path: string) => {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: <RootLayout />,
        children: [
          { index: true, element: <p>Home page</p> },
          { path: "users", element: <p>Users page</p> },
          {
            path: "*",
            element: <NotFoundPage />,
            handle: { title: "Page not found", notFound: true },
          },
        ],
      },
    ],
    { initialEntries: [path] }
  );
  render(<RouterProvider router={router} />);
  return router;
};

afterEach(() => {
  auth.user = null;
});

describe("the 404 page", () => {
  it("replaces the silent redirect for a signed-in user, with the path", async () => {
    auth.user = { sub: "u1" };
    const router = mount("/no/such/page");

    expect(
      await screen.findByRole("heading", { name: "Page not found" })
    ).toBeVisible();
    expect(screen.getByText("/no/such/page")).toBeVisible();
    expect(screen.getByText("Top bar")).toBeVisible();
    expect(router.state.location.pathname).toBe("/no/such/page");
  });

  it("shows for a signed-out visitor instead of the sign-in prompt", async () => {
    mount("/no/such/page");

    expect(
      await screen.findByRole("heading", { name: "Page not found" })
    ).toBeVisible();
    expect(screen.queryByText("Sign in to Tereo")).toBeNull();
  });

  it("still asks a signed-out visitor to sign in on a real page", async () => {
    mount("/users");

    expect(await screen.findByText("Sign in to Tereo")).toBeVisible();
    expect(screen.queryByText("Page not found")).toBeNull();
  });

  it("goes home from the button", async () => {
    auth.user = { sub: "u1" };
    const router = mount("/nope");

    await userEvent.click(
      await screen.findByRole("button", { name: "Go home" })
    );

    expect(router.state.location.pathname).toBe("/");
  });
});
