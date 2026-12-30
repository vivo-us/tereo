import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { SubNav } from ".";

const renderAt = (path: string) => {
  const router = createMemoryRouter(
    [
      {
        path: "/things/:id",
        element: (
          <>
            <SubNav
              label="Thing"
              items={[
                { label: "Details", to: "." },
                { label: "Members", to: "members" },
              ]}
            />
            <Outlet />
          </>
        ),
        children: [
          { index: true, element: <p>The details</p> },
          { path: "members", element: <p>The members</p> },
        ],
      },
    ],
    { initialEntries: [path] }
  );
  render(<RouterProvider router={router} />);
  return router;
};

const current = () =>
  screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("aria-current") === "page")
    .map((a) => a.textContent);

describe("SubNav", () => {
  it("links to each sub-route and marks only the open one", () => {
    renderAt("/things/1/members");

    expect(screen.getByRole("navigation", { name: "Thing" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      "/things/1"
    );
    expect(screen.getByRole("link", { name: "Members" })).toHaveAttribute(
      "href",
      "/things/1/members"
    );
    expect(current()).toEqual(["Members"]);
  });

  it("works by keyboard and follows back", async () => {
    const user = userEvent.setup();
    const router = renderAt("/things/1");
    expect(current()).toEqual(["Details"]);

    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("The members")).toBeVisible();
    expect(current()).toEqual(["Members"]);

    await router.navigate(-1);
    expect(await screen.findByText("The details")).toBeVisible();
    expect(current()).toEqual(["Details"]);
  });
});
