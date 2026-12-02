import type { AxiosResponse } from "axios";

/**
 * A resource with the ETag core returned with it, as `version`: the value an
 * update takes as `ifMatch`. A field of the resource's own (a file object's
 * `etag`, its content hash) is never overwritten.
 */
export type WithVersion<T> = T & { version: string };

/**
 * Every update needs the resource's current ETag: the `version` of its
 * `get…` or of the last update's result.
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

export const withVersion = <T>(res: AxiosResponse<T>): WithVersion<T> => ({
  ...res.data,
  version: String(res.headers?.etag ?? ""),
});
