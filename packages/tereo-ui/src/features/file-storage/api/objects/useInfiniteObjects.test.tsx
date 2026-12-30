import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import useInfiniteDeletedObjects from "./useInfiniteDeletedObjects";
import useInfiniteObjectPrefixes from "./useInfiniteObjectPrefixes";
import useInfiniteObjectVersions from "./useInfiniteObjectVersions";
import { act, renderHook, waitFor } from "@testing-library/react";
import useInfiniteSearchObjects from "./useInfiniteSearchObjects";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UseInfiniteReturn } from "@kosmeo-ui/react";
import { authMock } from "@/testing/authMock";
import type { ReactNode } from "react";

vi.mock("@/lib/auth", async () =>
  (await import("@/testing/authMock")).mockAuthModule()
);

const urls = () => authMock.axios.get.mock.calls.map((c) => c[0] as string);

const show = (hook: () => UseInfiniteReturn<object>) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};

const HOOKS: [string, () => UseInfiniteReturn<object>][] = [
  ["useInfiniteObjectPrefixes", () => useInfiniteObjectPrefixes("b", "")],
  ["useInfiniteDeletedObjects", () => useInfiniteDeletedObjects("b", "")],
  ["useInfiniteSearchObjects", () => useInfiniteSearchObjects("b", "", "a")],
  ["useInfiniteObjectVersions", () => useInfiniteObjectVersions("b", "o1")],
];

describe.each(HOOKS)("%s", (_name, hook) => {
  beforeEach(() => {
    authMock.permissions = ["tereo.files.objects.read"];
    authMock.axios.get.mockReset();
    authMock.axios.get.mockImplementation(async (url: string) => ({
      data: url.includes("cursor=c2")
        ? { data: [{ id: "2" }], hasMore: false, limit: 1, nextCursor: null }
        : { data: [{ id: "1" }], hasMore: true, limit: 1, nextCursor: "c2" },
    }));
  });

  it("loads the next page once, however often it is asked while loading", async () => {
    const { result } = show(hook);
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => {
      result.current.loadMore();
      result.current.loadMore();
    });

    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(urls().filter((u) => u.includes("cursor=c2"))).toHaveLength(1);
    expect(result.current.hasMore).toBe(false);
  });

  it("does not load a page when the table reports the same query again", async () => {
    const { result } = show(hook);
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.onQueryChange("limit=25"));
    act(() => result.current.onQueryChange("limit=25"));

    expect(urls()).toHaveLength(1);
  });
});
