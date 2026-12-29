import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import { authMock } from "@/testing/authMock";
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
  requestedAt: new Date(Date.now() - 60_000).toISOString(),
  expiresAt: new Date(Date.now() + 540_000).toISOString(),
  ownerTypes: ["user"],
  reenrolment: null,
  organizationsHasMore: false,
  otherPendingRequests: 0,
  softwareId: null,
  softwareVersion: null,
  roles: [
    {
      name: "code-hq_worker",
      displayName: "Worker",
      description: null,
      permissions: [
        {
          name: "code-hq.work.write",
          displayName: "Do work",
          description: null,
        },
      ],
    },
  ],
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

const Location = () => {
  const { search } = useLocation();
  return <output data-testid="location">{search}</output>;
};

const renderAt = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <DevicePage />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>
  );

const search = () => screen.getByTestId("location").textContent;
const approveButton = () =>
  screen.findByRole("button", { name: "Approve for Code HQ" });

beforeEach(() => {
  authMock.axios.get.mockReset();
  authMock.axios.post.mockReset();
});

describe("DevicePage", () => {
  it("formats a typed code as the device shows it, then looks it up", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    renderAt("/device");
    const input = screen.getByLabelText(/Code/);
    expect(input).toHaveAttribute("autocapitalize", "characters");
    expect(input).toHaveAttribute("spellcheck", "false");
    expect(input).toHaveAttribute("autocomplete", "off");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    fireEvent.change(input, { target: { value: "bcdf ghjk" } });
    expect(input).toHaveValue("BCDF-GHJK");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(search()).toBe("?user_code=BCDF-GHJK");
    await waitFor(() =>
      expect(authMock.axios.get).toHaveBeenCalledWith(
        "/v1/account/device-approvals/BCDFGHJK"
      )
    );
  });

  it("puts the canonical code in the address bar", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    renderAt("/device?user_code=bcdfghjk");
    await waitFor(() => expect(search()).toBe("?user_code=BCDF-GHJK"));
  });

  it("shows the request and what the device may do, warns, and approves only on a click", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    authMock.axios.post.mockResolvedValue({ data: { status: "approved" } });
    renderAt("/device?user_code=ABCD-EFGH");

    expect(await screen.findByText("Build box")).toBeInTheDocument();
    expect(screen.getByText("Linux runner")).toBeInTheDocument();
    expect(screen.getByText(/203\.0\.113\.9/)).toBeInTheDocument();
    expect(
      screen.getByText("What it will be able to do in Acme")
    ).toBeInTheDocument();
    expect(screen.getByText("Worker")).toBeInTheDocument();
    expect(screen.getByText(/: Do work/)).toBeInTheDocument();
    expect(screen.getByText(/\(in \d+:\d\d\)/)).toBeInTheDocument();
    expect(
      screen.getByText("Only approve a request you started")
    ).toBeInTheDocument();
    expect(authMock.axios.post).not.toHaveBeenCalled();

    // One organization is pre-selected and the viewer is the only owner on offer.
    fireEvent.click(await approveButton());
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/device-approvals/ABCDEFGH/approve",
        { organizationId: "o1", owner: { type: "user", userId: "me" } }
      )
    );
    expect(await screen.findByText(/Approved\./)).toBeInTheDocument();
    expect(search()).toBe("");
  });

  it("denies on a click and drops the code from the address bar", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    authMock.axios.post.mockResolvedValue({ data: { status: "denied" } });
    renderAt("/device?user_code=ABCD-EFGH");

    fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
    expect(await screen.findByText(/Denied\./)).toBeInTheDocument();
    expect(authMock.axios.post).toHaveBeenCalledWith(
      "/v1/account/device-approvals/ABCDEFGH/deny"
    );
    expect(search()).toBe("");
    fireEvent.click(
      screen.getByRole("button", { name: "Connect another device" })
    );
    expect(screen.getByLabelText(/Code/)).toHaveValue("");
  });

  it("warns when other requests for the device are waiting", async () => {
    authMock.axios.get.mockResolvedValue({
      data: { ...approval, otherPendingRequests: 2 },
    });
    renderAt("/device?user_code=ABCD-EFGH");
    expect(
      await screen.findByText(/2 other requests to enroll this device again/)
    ).toBeInTheDocument();
  });

  it("searches organizations when there are more than one page of them", async () => {
    authMock.axios.get.mockResolvedValue({
      data: { ...approval, organizationsHasMore: true },
    });
    renderAt("/device?user_code=ABCD-EFGH");
    fireEvent.change(await screen.findByLabelText("Find an organization"), {
      target: { value: "acm" },
    });
    await waitFor(() =>
      expect(authMock.axios.get).toHaveBeenCalledWith(
        "/v1/account/device-approvals/ABCDEFGH",
        { params: { search: "acm" } }
      )
    );
    expect(screen.getByText("Build box")).toBeInTheDocument();
  });

  it.each([
    [409, "already_decided", /already approved or denied/],
    [410, "expired_token", /has expired/],
  ])("explains a %i %s lookup", async (status, error, message) => {
    authMock.axios.get.mockRejectedValue({
      response: { status, data: { error } },
    });
    renderAt("/device?user_code=ZZZZ-ZZZZ");
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("stops an expired code from being approved", async () => {
    authMock.axios.get.mockResolvedValue({
      data: {
        ...approval,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
    });
    renderAt("/device?user_code=ABCD-EFGH");
    expect(
      await screen.findByText(/This code has expired/)
    ).toBeInTheDocument();
    expect(await approveButton()).toBeDisabled();
  });

  it("says so when the code is unknown, and offers another", async () => {
    authMock.axios.get.mockRejectedValue({
      response: { status: 404, data: { error: "not_found" } },
    });
    renderAt("/device?user_code=ZZZZ-ZZZZ");
    expect(
      await screen.findByText(/No request has this code/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try another code" }));
    expect(search()).toBe("");
    expect(screen.getByLabelText(/Code/)).toHaveValue("");
  });

  it("says when to try again after too many wrong codes", async () => {
    authMock.axios.get.mockRejectedValue({
      response: {
        status: 429,
        headers: { "retry-after": "120" },
        data: { error: "too_many_requests" },
      },
    });
    renderAt("/device?user_code=ZZZZ-ZZZZ");
    expect(
      await screen.findByText(/Try again in 2 minutes/)
    ).toBeInTheDocument();
  });

  it("shows a refused approval", async () => {
    authMock.axios.get.mockResolvedValue({ data: approval });
    authMock.axios.post.mockRejectedValue({
      response: { status: 409, data: { error: "device_limit_reached" } },
    });
    renderAt("/device?user_code=ABCD-EFGH");
    fireEvent.click(await approveButton());
    expect(await screen.findByText(/most devices/)).toBeInTheDocument();
  });

  it("finds another member by search, among every page of members", async () => {
    const member = (id: string, name: string) => ({
      id: `m-${id}`,
      memberRole: "member",
      createdAt: "2026-12-01T00:00:00Z",
      user: { id, email: `${id}@acme.test`, name, isActive: true },
    });
    authMock.axios.get.mockImplementation(async (url: string) =>
      url.includes("/members")
        ? {
            data: {
              data: [
                member("me", "Me"),
                member("bob", "Bob"),
                member("cy", "Cy"),
              ],
              hasMore: false,
              nextCursor: null,
            },
          }
        : {
            data: {
              ...approval,
              organizations: [
                { ...approval.organizations[0], mayEnrolOthers: true },
              ],
            },
          }
    );
    authMock.axios.post.mockResolvedValue({ data: { status: "approved" } });
    renderAt("/device?user_code=ABCD-EFGH");

    fireEvent.click(
      await screen.findByRole("radio", {
        name: "Another member of the organization",
      })
    );
    const picker = await screen.findByLabelText(/Member/);
    await waitFor(() => expect(picker).not.toBeDisabled());
    fireEvent.focus(picker);
    fireEvent.change(picker, { target: { value: "bo" } });
    expect(screen.queryByText("Me (me@acme.test)")).toBeNull();
    fireEvent.mouseDown(await screen.findByText("Bob (bob@acme.test)"));
    fireEvent.click(await approveButton());
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/device-approvals/ABCDEFGH/approve",
        { organizationId: "o1", owner: { type: "user", userId: "bob" } }
      )
    );
  });

  it("fixes the owner of a re-enrollment and shows its software", async () => {
    authMock.axios.get.mockResolvedValue({
      data: {
        ...approval,
        softwareId: "robot",
        softwareVersion: "1.4.0",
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
      await screen.findByText(/Re-enroll existing device "Old box"/)
    ).toBeInTheDocument();
    expect(screen.getByText("robot 1.4.0")).toBeInTheDocument();
    expect(
      screen.queryByText("Organization", { selector: "label" })
    ).toBeNull();
    fireEvent.click(await approveButton());
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/device-approvals/ABCDEFGH/approve",
        { organizationId: "o1", owner: { type: "organization" } }
      )
    );
  });
});
