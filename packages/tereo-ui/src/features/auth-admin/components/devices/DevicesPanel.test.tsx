import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/testing/render";
import type { Device } from "@/lib/types/device";
import { authMock } from "@/testing/authMock";
import { DevicesPanel } from "./DevicesPanel";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const device = (over: Partial<Device> = {}): Device => ({
  id: "d1",
  userId: "du1",
  clientId: "code-hq-devices",
  service: { id: "s1", slug: "code-hq", name: "Code HQ" },
  organization: { id: "o1", name: "Acme", slug: "acme" },
  owner: { type: "user", id: "u1", email: "ann@acme.test", name: "Ann" },
  enrolledBy: null,
  name: "Build box",
  description: "Linux runner",
  softwareId: null,
  softwareVersion: null,
  status: "active",
  statusReason: null,
  keys: [{ kid: "k1", alg: "ES256", thumbprint: "t" }],
  lastSeenAt: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...over,
});

const page = (rows: Device[]) => ({
  data: {
    data: rows,
    hasMore: false,
    limit: 50,
    nextCursor: null,
    total: rows.length,
  },
});

beforeEach(() => {
  authMock.permissions = [];
  authMock.organizations = [];
  authMock.axios.get.mockReset();
  authMock.axios.post.mockReset();
  authMock.axios.patch.mockReset();
});

describe("DevicesPanel", () => {
  it("lists the devices a filter picks", async () => {
    authMock.axios.get.mockResolvedValue(page([device()]));
    renderWithProviders(
      <DevicesPanel
        scope="admin"
        filter={{ "filter[ownerUserId]": "u1" }}
        showOwner={false}
      />
    );

    expect(await screen.findByText("Build box")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Never")).toBeInTheDocument();
    expect(authMock.axios.get).toHaveBeenCalledWith(
      "/v1/admin/devices",
      expect.objectContaining({
        params: expect.objectContaining({ "filter[ownerUserId]": "u1" }),
      })
    );
  });

  it("lists an account's own devices from the account endpoint", async () => {
    authMock.axios.get.mockResolvedValue(page([]));
    renderWithProviders(<DevicesPanel scope="account" />);
    expect(await screen.findByText("No devices")).toBeInTheDocument();
    expect(authMock.axios.get).toHaveBeenCalledWith(
      "/v1/account/devices",
      expect.anything()
    );
  });

  it("revokes a device after confirming", async () => {
    authMock.axios.get.mockResolvedValue(page([device()]));
    authMock.axios.post.mockResolvedValue({
      data: device({ status: "revoked" }),
    });
    renderWithProviders(<DevicesPanel scope="account" />);

    fireEvent.click(await screen.findByRole("button", { name: "Build box" }));
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    expect(authMock.axios.post).not.toHaveBeenCalled();
    const confirm = (
      await screen.findAllByRole("button", { name: "Revoke" })
    ).at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/account/devices/d1/revoke"
      )
    );
  });

  it("offers no actions without write access, or on a revoked device", async () => {
    authMock.axios.get.mockResolvedValue(
      page([device({ status: "revoked", statusReason: "owner" })])
    );
    renderWithProviders(<DevicesPanel scope="admin" />);
    fireEvent.click(await screen.findByText("Build box"));
    expect(await screen.findByText(/By its owner/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
  });

  const openAsAdmin = async (over: Partial<Device> = {}) => {
    authMock.axios.get.mockImplementation(async (url: string) =>
      url.includes("/members")
        ? { data: { data: [], hasMore: false, nextCursor: null } }
        : page([device(over)])
    );
    renderWithProviders(<DevicesPanel scope="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: "Build box" }));
  };

  it("lets an owner of the device's organization act without the global permission", async () => {
    authMock.organizations = [
      { id: "o1", name: "Acme", slug: "acme", memberRole: "admin" },
    ];
    await openAsAdmin();
    expect(
      await screen.findByRole("button", { name: "Require re-enrollment" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move" })).toBeInTheDocument();
  });

  it("says why a reader cannot change the device", async () => {
    authMock.permissions = ["tereo.devices.read"];
    authMock.organizations = [
      { id: "o1", name: "Acme", slug: "acme", memberRole: "member" },
    ];
    await openAsAdmin();
    expect(
      await screen.findByText(/or an owner or admin of Acme, can change/)
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
  });

  it("shows each key's thumbprint as text", async () => {
    authMock.permissions = ["tereo.devices.read"];
    await openAsAdmin({
      keys: [{ kid: "k1", alg: "ES256", thumbprint: "thumb-1" }],
    });
    expect(await screen.findByText("thumb-1")).toBeInTheDocument();
    expect(screen.getByText("k1")).toBeInTheDocument();
  });

  it("requires re-enrollment only after confirming", async () => {
    authMock.permissions = ["tereo.devices.write"];
    authMock.axios.post.mockResolvedValue({
      data: device({ status: "reenrolment_required" }),
    });
    await openAsAdmin();
    fireEvent.click(
      await screen.findByRole("button", { name: "Require re-enrollment" })
    );
    expect(authMock.axios.post).not.toHaveBeenCalled();
    const confirm = (
      await screen.findAllByRole("button", { name: "Require re-enrollment" })
    ).at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/admin/devices/d1/require-reenrolment"
      )
    );
  });

  it("confirms a move that purges the history, and says it cannot be undone", async () => {
    authMock.permissions = ["tereo.devices.write"];
    authMock.axios.post.mockResolvedValue({ data: device() });
    await openAsAdmin();
    fireEvent.click(await screen.findByRole("button", { name: "Move" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Purge it" }));
    expect(screen.getByText(/Purging cannot be undone/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Move" }).at(-1)!);
    expect(authMock.axios.post).not.toHaveBeenCalled();
    fireEvent.click(
      await screen.findByRole("button", { name: "Move and purge" })
    );
    await waitFor(() =>
      expect(authMock.axios.post).toHaveBeenCalledWith(
        "/v1/admin/devices/d1/move",
        { owner: { type: "organization" }, history: "purge" }
      )
    );
  });
});
