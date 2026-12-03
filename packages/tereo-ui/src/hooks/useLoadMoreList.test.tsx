import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import useLoadMoreList from "./useLoadMoreList";
import type { AxiosInstance } from "axios";
import type { ReactNode } from "react";

const page = (ids: string[], next: string | null) => ({
  data: {
    data: ids.map((id) => ({ id })),
    hasMore: !!next,
    limit: 50,
    nextCursor: next,
    prevCursor: null,
  },
});

describe("useLoadMoreList", () => {
  it("shows a row repeated on a later page once", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(page(["a", "b"], "c1"))
      .mockResolvedValueOnce(page(["b", "c"], null));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(
      () =>
        useLoadMoreList<{ id: string }>({
          axios: { get } as unknown as AxiosInstance,
          queryKey: ["x"],
          endpoint: "/v1/x",
        }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    await act(() => result.current.fetchNextPage());
    await waitFor(() =>
      expect(result.current.rows.map((r) => r.id)).toEqual(["a", "b", "c"])
    );
  });
});
