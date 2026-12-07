import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { render, screen } from "@testing-library/react";
import { authMock } from "@/testing/authMock";
import SharedPage from "./SharedPage";

const head = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({
  usePublicAxios: () => ({
    defaults: { baseURL: "http://core.test/v1/files" },
    head,
    post: authMock.axios.post,
  }),
}));

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/shared/tok"]}>
      <Routes>
        <Route path="/shared/:token" element={<SharedPage />} />
      </Routes>
    </MemoryRouter>
  );

beforeEach(() => head.mockReset());

describe("SharedPage", () => {
  it("shows an unavailable link in the same card as the sign-in pages", async () => {
    head.mockResolvedValue({ status: 404 });
    renderPage();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Link unavailable" })
    ).toBeVisible();
    expect(screen.getByText(/invalid, expired, revoked/)).toBeVisible();
    expect(document.querySelector(".k-auth-page-card")).not.toBeNull();
  });

  it("asks for the password of a protected share in that card too", async () => {
    head.mockResolvedValue({ status: 401 });
    renderPage();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Enter password" })
    ).toBeVisible();
    expect(screen.getByLabelText("Password")).toBeVisible();
    expect(screen.getByRole("button", { name: "Unlock" })).toBeDisabled();
  });

  it("says when there are too many attempts", async () => {
    head.mockResolvedValue({ status: 429 });
    renderPage();

    expect(await screen.findByText("Too many attempts")).toBeVisible();
  });
});
