import type { AxiosResponse } from "axios";

/** A resource with the ETag core returned with it. */
export type WithEtag<T> = T & { etag: string };

/**
 * Every update needs the resource's current ETag, from its `get…` or the
 * last update's result.
 * A stale one is `412 precondition_failed`: fetch the resource again.
 */
export interface UpdateOptions {
  ifMatch: string;
}

/**
 * A `PUT` that creates: `ifNoneMatch: "*"` creates only while nothing exists
 * (`412` once something does); `ifMatch` updates the version read.
 */
export type UpsertOptions = UpdateOptions | { ifNoneMatch: "*" };

export const ifMatchHeaders = (
  options: UpsertOptions
): Record<string, string> =>
  "ifNoneMatch" in options
    ? { "If-None-Match": options.ifNoneMatch }
    : { "If-Match": options.ifMatch };

export const withEtag = <T>(res: AxiosResponse<T>): WithEtag<T> => ({
  ...res.data,
  etag: String(res.headers?.etag ?? ""),
});
