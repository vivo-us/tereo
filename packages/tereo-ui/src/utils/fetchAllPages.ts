import type { AxiosInstance } from "axios";

interface CursorPage<T> {
  data: T[];
  hasMore: boolean;
  nextCursor: string | null;
  prevCursor?: string | null;
}

/**
 * Appends `page` to `rows`, leaving out a row whose `id` is already there:
 * a row whose sort value changed between pages can come back on a later one
 * (standard 5.15). Rows without an `id` are kept as they are.
 */
export const appendNew = <T>(rows: T[], page: T[], seen: Set<unknown>) => {
  for (const row of page) {
    const id = (row as { id?: unknown } | null)?.id;
    if (id !== undefined && id !== null) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    rows.push(row);
  }
  return rows;
};

/** Core's list endpoints cap `limit` at 200 and never return a total. */
const PAGE_SIZE = 200;

/**
 * Walks a cursor-paginated core list endpoint to the end. For pickers that
 * need every row (role permissions, user roles) — core has no `limit=0`.
 */
const fetchAllPages = async <T>(
  axios: AxiosInstance,
  endpoint: string,
  params: Record<string, string> = {}
): Promise<T[]> => {
  const rows: T[] = [];
  const seen = new Set<unknown>();
  let cursor: string | null = null;
  do {
    const res: { data: CursorPage<T> } = await axios.get<CursorPage<T>>(
      endpoint,
      {
        params: {
          ...params,
          limit: PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
        },
      }
    );
    appendNew(rows, res.data.data, seen);
    cursor = res.data.hasMore ? res.data.nextCursor : null;
  } while (cursor);
  return rows;
};

/** How often `fetchAllPagesAtVersion` reads again when the parent changes. */
const VERSION_ATTEMPTS = 4;

/**
 * `fetchAllPages` for a sub-collection whose pages carry the parent's ETag
 * (a group's roles), which an update of the whole set sends as `If-Match`.
 * Each page's ETag must be the first's: a different one means the parent
 * changed between pages, so every page is read again.
 */
export const fetchAllPagesAtVersion = async <T>(
  axios: AxiosInstance,
  endpoint: string
): Promise<{ rows: T[]; etag: string | undefined }> => {
  for (let attempt = 0; attempt < VERSION_ATTEMPTS; attempt++) {
    const rows: T[] = [];
    const seen = new Set<unknown>();
    const etags: (string | undefined)[] = [];
    let cursor: string | null = null;
    do {
      const res: { data: CursorPage<T>; headers?: object } = await axios.get<
        CursorPage<T>
      >(endpoint, {
        params: { limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) },
      });
      etags.push(
        (res.headers as Record<string, unknown> | undefined)?.etag as
          string | undefined
      );
      if (etags[etags.length - 1] !== etags[0]) break;
      appendNew(rows, res.data.data, seen);
      cursor = res.data.hasMore ? res.data.nextCursor : null;
    } while (cursor);
    if (etags.every((etag) => etag === etags[0])) {
      return { rows, etag: etags[0] };
    }
  }
  throw new Error(`${endpoint} kept changing while it was read`);
};

export default fetchAllPages;
