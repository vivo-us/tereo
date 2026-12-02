import type { AxiosResponse } from "axios";

/** A resource with the ETag core returned with it. */
export type WithEtag<T> = T & { etag: string };

/**
 * Every update needs the resource's current ETag (from its `get…`, or the
 * last update's result), or `"*"` to overwrite whatever version is current.
 * A stale one is `412 precondition_failed`: fetch the resource again.
 */
export interface UpdateOptions {
  ifMatch: string;
}

export const ifMatchHeaders = (options: UpdateOptions) => ({
  "If-Match": options.ifMatch,
});

export const withEtag = <T>(res: AxiosResponse<T>): WithEtag<T> => ({
  ...res.data,
  etag: String(res.headers?.etag ?? ""),
});
