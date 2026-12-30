import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authMock } from "@/testing/authMock";
import { AuditLogList } from "./AuditLogList";
import { act } from "react";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const lists = () =>
  authMock.axios.get.mock.calls
    .map((c) => decodeURIComponent(c[0] as string))
    .filter((url) => url.startsWith("/entries?"));

const open = async (path: string) => {
  const router = createMemoryRouter(
    [{ path: "/audit-log/entries", element: <AuditLogList /> }],
    { initialEntries: [path] }
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
  await waitFor(() => expect(lists().length).toBeGreaterThan(0));
  return router;
};

const setEntityName = (value: string) => {
  const field = screen.getByRole("textbox", { name: "Entity Name" });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: "Enter" });
};

describe("AuditLogList", () => {
  beforeEach(() => {
    authMock.permissions = ["tereo.audit.read"];
    authMock.axios.get.mockReset();
    authMock.axios.get.mockImplementation(async (url: string) => ({
      data: url.startsWith("/entries/facets")
        ? { sources: ["tereo"], entityTypes: ["bucket"], metadataKeys: [] }
        : { data: [], hasMore: false, limit: 50, nextCursor: null },
    }));
  });

  it("asks for the URL's filters first and leaves the URL as it was", async () => {
    const router = await open("/audit-log/entries?entityName=invoices&dir=asc");

    expect(lists()[0]).toContain("filter[entityName]=invoices");
    expect(lists()[0]).toContain("sortDir=asc");
    expect(router.state.location.search).toBe("?entityName=invoices&dir=asc");
  });

  it("writes the first filter the user applies to the URL", async () => {
    const router = await open("/audit-log/entries");

    setEntityName("invoices");

    await waitFor(() =>
      expect(router.state.location.search).toBe("?entityName=invoices")
    );
    expect(lists().at(-1)).toContain("filter[entityName]=invoices");
  });

  it("follows links to other filters, and back to the ones the user applied", async () => {
    const router = await open("/audit-log/entries");
    const field = () => screen.getByRole("textbox", { name: "Entity Name" });
    setEntityName("invoices");
    await waitFor(() =>
      expect(router.state.location.search).toBe("?entityName=invoices")
    );

    await act(() => router.navigate("/audit-log/entries?entityName=reports"));
    await waitFor(() => expect(field()).toHaveValue("reports"));
    expect(router.state.location.search).toBe("?entityName=reports");

    await act(() => router.navigate("/audit-log/entries?entityName=invoices"));
    await waitFor(() => expect(field()).toHaveValue("invoices"));
    expect(lists().at(-1)).toContain("filter[entityName]=invoices");
  });
});
