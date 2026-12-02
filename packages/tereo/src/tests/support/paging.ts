import { expect } from "vitest";

export interface PageBody {
  data: { id: string }[];
  hasMore: boolean;
  nextCursor: string | null;
  prevCursor: string | null;
}

const MAX_PAGES = 50;

/**
 * Pages through a list to its end by `nextCursor`, then back to its start by
 * `prevCursor`, and returns the row ids of every page in the order each
 * walk read them. A list that pages correctly gives
 * `backward == forward.reverse()`.
 */
export const walkPages = async (
  get: (query: Record<string, string>) => Promise<PageBody>,
  query: Record<string, string>
): Promise<{ forward: string[][]; backward: string[][]; first: PageBody }> => {
  const ids = (page: PageBody) => page.data.map((row) => row.id);

  const first = await get(query);
  const forward = [ids(first)];
  let page = first;
  while (page.nextCursor) {
    page = await get({ ...query, cursor: page.nextCursor });
    forward.push(ids(page));
    expect(forward.length).toBeLessThan(MAX_PAGES);
  }

  const backward = [ids(page)];
  while (page.prevCursor) {
    page = await get({ ...query, cursor: page.prevCursor });
    backward.push(ids(page));
    expect(backward.length).toBeLessThan(MAX_PAGES);
  }
  return { forward, backward, first };
};

/** A `get` for `walkPages` over `url` with a bearer token. */
export const pageGetter =
  (url: string, token: string) =>
  async (query: Record<string, string>): Promise<PageBody> => {
    const response = await fetch(`${url}?${new URLSearchParams(query)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    return (await response.json()) as PageBody;
  };
