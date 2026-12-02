import type { AxiosInstance, AxiosRequestConfig } from "axios";
import { isAxiosError } from "axios";

/**
 * Core requires `If-Match` on every update, with the ETag of the version the
 * user edited, so one admin's save never silently overwrites another's. A
 * detail read keeps its ETag on the data it returns (`versioned`, read back
 * with `etagOf`); an update sends the ETag of the data its form or button
 * started from (`ifMatch`), never one fetched just before writing. A `412`
 * means someone else changed it since: the caller reloads that version and
 * the user applies their change again.
 */
const ETAG = Symbol("etag");
const installed = new WeakSet<AxiosInstance>();

/**
 * A detail read's body, carrying the response's ETag. Queries returning it
 * set `structuralSharing: false` (`VERSIONED`): sharing would copy the data
 * without it.
 */
export const versioned = <T>(res: {
  data: T;
  headers?: Record<string, unknown> | object;
}): T => {
  const etag = (res.headers as Record<string, unknown> | undefined)?.etag;
  if (typeof etag === "string" && res.data && typeof res.data === "object") {
    Object.defineProperty(res.data, ETAG, { value: etag, configurable: true });
  }
  return res.data;
};

/** Query options for a `versioned` read. */
export const VERSIONED = { structuralSharing: false } as const;

/** The ETag a `versioned` read returned with this data. */
export const etagOf = (data: unknown): string | undefined =>
  data && typeof data === "object"
    ? ((data as Record<symbol, string | undefined>)[ETAG] ?? undefined)
    : undefined;

/** Whether two reads are the same version: by ETag, else the same data. */
export const sameVersion = (a: unknown, b: unknown): boolean => {
  const [ea, eb] = [etagOf(a), etagOf(b)];
  return ea !== undefined && eb !== undefined ? ea === eb : a === b;
};

/**
 * The "version" of something that isn't there yet (a lifecycle policy or SCIM
 * connection a `PUT` creates): `ifMatch` sends `If-None-Match: *`, so core
 * creates it only while it is still absent and answers `412` if one appeared
 * since.
 */
export const IF_ABSENT = Symbol("absent");

/**
 * Marks a request config `ifMatch` made, so the conflict handler knows a
 * `412` as a stale update rather than another precondition (a conditional
 * upload's, say). Axios keeps it on the config and never sends it.
 */
const IF_MATCH_UPDATE = "ifMatchUpdate";

/**
 * The request config sending `If-Match` with the ETag of the version being
 * edited. Without one the update is a bug: development throws, production
 * sends none and core refuses it with `428`.
 */
export const ifMatch = (
  etag: string | typeof IF_ABSENT | undefined
): AxiosRequestConfig => {
  const marked = (headers: Record<string, string>) =>
    ({ headers, [IF_MATCH_UPDATE]: true }) as AxiosRequestConfig;
  if (etag === IF_ABSENT) return marked({ "If-None-Match": "*" });
  if (etag) return marked({ "If-Match": etag });
  if (import.meta.env.DEV) {
    throw new Error(
      "An update without the ETag of the version it edits: pass the ETag of the read that populated it"
    );
  }
  return {};
};

export const STALE_WRITE_MESSAGE =
  "Someone else changed this since you opened it. Their version is loaded now: check it and make your change again.";

/** Whether an update failed because the resource changed since it was read. */
export const isConflict = (error: unknown): boolean =>
  isAxiosError(error) && error.response?.status === 412;

/**
 * Whether an update sent with `ifMatch` failed because the resource changed
 * since it was read: core's `412 precondition_failed` to that update, not a
 * `412` another precondition gave.
 */
export const isStaleUpdate = (error: unknown): boolean =>
  isConflict(error) &&
  isAxiosError(error) &&
  (error.response?.data as { error?: unknown } | undefined)?.error ===
    "precondition_failed" &&
  (error.config as Record<string, unknown> | undefined)?.[IF_MATCH_UPDATE] ===
    true;

/** Calls `onStale` on every stale update (`isStaleUpdate`) the client sends. */
export const installConflictHandler = (
  instance: AxiosInstance,
  onStale: () => void
): void => {
  if (installed.has(instance)) return;
  installed.add(instance);
  instance.interceptors.response.use(undefined, (error: unknown) => {
    if (isStaleUpdate(error)) onStale();
    return Promise.reject(error);
  });
};
