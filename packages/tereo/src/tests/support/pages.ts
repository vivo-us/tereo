import { BASE_URL } from "./auth/constants.js";

export interface ListPage {
  status: number;
  etag: string | null;
  body: {
    data: { id: string }[];
    hasMore: boolean;
    limit: number;
    nextCursor: string | null;
    prevCursor: string | null;
    error?: string;
  };
}

/** One page of a core list, with its ETag header. */
export const getPage = async (
  path: string,
  token: string,
  query: Record<string, string> = {}
): Promise<ListPage> => {
  const qs = new URLSearchParams(query).toString();
  const res = await fetch(`${BASE_URL}${path}${qs ? `?${qs}` : ""}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return {
    status: res.status,
    etag: res.headers.get("etag"),
    body: (await res.json()) as ListPage["body"],
  };
};

/**
 * Reads a list forward to its end `limit` rows at a time, then back from the
 * last page to the first with each `prevCursor`; returns the pages read
 * forward and the ids read back, in list order.
 */
export const walkPages = async (
  path: string,
  token: string,
  query: Record<string, string>
) => {
  const pages: ListPage[] = [];
  let cursor: string | null = null;
  do {
    const page = await getPage(path, token, {
      ...query,
      ...(cursor ? { cursor } : {}),
    });
    if (page.status !== 200) throw new Error(JSON.stringify(page.body));
    pages.push(page);
    cursor = page.body.hasMore ? page.body.nextCursor : null;
  } while (cursor);

  const back: string[][] = [];
  let prev = pages[pages.length - 1].body.prevCursor;
  while (prev) {
    const page = await getPage(path, token, { ...query, cursor: prev });
    if (page.status !== 200) throw new Error(JSON.stringify(page.body));
    back.unshift(page.body.data.map((r) => r.id));
    prev = page.body.prevCursor;
  }
  return {
    pages,
    forward: pages.flatMap((p) => p.body.data.map((r) => r.id)),
    backward: [
      ...back.flat(),
      ...pages[pages.length - 1].body.data.map((r) => r.id),
    ],
  };
};

/**
 * Reads the list's first page with `includeTotal=true`, and a second page
 * when there is one, and returns the `total` each answered (they must be
 * the same: the count ignores the cursor); reads it once more without the
 * flag and returns whether that page left `total` out.
 */
export const readTotals = async (
  path: string,
  token: string,
  query: Record<string, string> = {}
) => {
  const first = await getPage(path, token, { ...query, includeTotal: "true" });
  if (first.status !== 200) throw new Error(JSON.stringify(first.body));
  const next = first.body.nextCursor
    ? await getPage(path, token, {
        ...query,
        includeTotal: "true",
        cursor: first.body.nextCursor,
      })
    : null;
  const plain = await getPage(path, token, query);
  const totalOf = (page: ListPage | null) =>
    (page?.body as { total?: number } | undefined)?.total;
  return {
    total: totalOf(first),
    nextTotal: next ? totalOf(next) : totalOf(first),
    omittedWithoutFlag: plain.status === 200 && !("total" in plain.body),
  };
};
