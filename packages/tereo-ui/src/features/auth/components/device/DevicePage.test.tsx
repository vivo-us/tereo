import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock } from "@/testing/authMock";
import { MemoryRouter } from "react-router";
import { DevicePage } from "./DevicePage";

vi.mock("@/lib/auth", async () => {
  const mock = (await import("@/testing/authMock")).mockAuthModule();
  return {
    ...mock,
    useAuth: () => ({ ...mock.useAuth(), user: { sub: "me" } }),
  };
});

const approval = {
  userCode: "ABCD-EFGH",
  status: "pending",
  service: { id: "s1", slug: "app", name: "Code HQ" },
  deviceName: "Build box",
  deviceDescription: "Linux runner",
  ipAddress: "203.0.113.9",
  location: "Austin, US",
  requestedAt: "2026-12-01T12:00:00Z",
  expiresAt: "2026-12-01T12:10:00Z",
  ownerTypes: ["user"],
  reenrolment: null,
  organizations: [
    {
      id: "o1",
      name: "Acme",
      slug: "acme",
      maySelfEnrol: true,
      mayEnrolOthers: false,
    },
  ],
};

const renderAt = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <DevicePage />
      </MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(() => {
  authMock.axios.get.mockReset();
  authMock.axios.post.mockReset();
});

describe("DevicePage", () => {
  it("asks for a code when none is given", () => {
    renderAt("/device");
    expect(screen.getByLabelText(/Code/)).toBeInTheDocument();
    expect(authMock.axios.get).not.toHaveBeenCalled();
  });

  it("shows the request but approves only on a click", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    authMock.axios.post.mockResolvedValue({ data: { status: "approved" } });
    renderAt("/device?user_code=abcd-efgh");

    expect(await screen.findByText("Build box")).toBeInTheDocument();
    expect(screen.getByText("Linux runner")).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.9/)).toBeInTheDocument();
    expect(authMock.axios.get).toHaveBeenCalledWith(
      "/v1/account/device-approvals/ABCDEFGH"
    );
    expect(authMock.axios.post).not.toHaveBeenCalled();

    // One organization is pre-selected and the viewer is the only owner on offer.
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/device-approvals/ABCDEFGH/approve",
        { organizationId: "o1", owner: { type: "user", userId: "me" } }
      )
    );
    expect(await screen.findByText(/Approved\./)).toBeInTheDocument();
  });

  it("denies on a click", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    authMock.axios.post.mockResolvedValue({ data: { status: "denied" } });
    renderAt("/device?user_code=ABCD-EFGH");

    fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
    expect(await screen.findByText(/Denied\./)).toBeInTheDocument();
    expect(authMock.axios.post).toHaveBeenCalledWith(
      "/v1/account/device-approvals/ABCDEFGH/deny"
    );
  });

  it("says so when the code is unknown", async () => {
    authMock.axios.get.mockRejectedValue({
      response: { status: 404, data: { error: "not_found" } },
    });
    renderAt("/device?user_code=ZZZZ-ZZZZ");
    expect(await screen.findByText(/expired or been used/)).toBeInTheDocument();
  });

  it("shows a refused approval", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    authMock.axios.post.mockRejectedValue({
      response: { status: 409, data: { error: "device_limit_reached" } },
    });
    renderAt("/device?user_code=ABCD-EFGH");
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText(/most devices/)).toBeInTheDocument();
  });

  it("fixes the owner of a re-enrolment", async () => {
    authMock.axios.get.mockResolvedValue({
      data: {
        ...approval,
        reenrolment: {
          name: "Old box",
          owner: { type: "organization", id: "o1", name: "Acme" },
          organization: { id: "o1", name: "Acme", slug: "acme" },
        },
      },
    });
    authMock.axios.post.mockResolvedValue({ data: { status: "approved" } });
    renderAt("/device?user_code=ABCD-EFGH");

    expect(
      await screen.findByText(/Re-enrol existing device "Old box"/)
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Organization", { selector: "label" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/device-approvals/ABCDEFGH/approve",
        { organizationId: "o1", owner: { type: "organization" } }
      )
    );
  });
});
