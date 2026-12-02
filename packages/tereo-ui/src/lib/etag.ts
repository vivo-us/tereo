import type { AxiosInstance, InternalAxiosRequestConfig } from "axios";
import { isAxiosError } from "axios";

/**
 * Core requires `If-Match` on every update. The UI sends the ETag of the
 * version it last read: each `GET` that returns one is remembered by path, and
 * a `PATCH` or `PUT` without its own `If-Match` sends the one for its path, or
 * for the nearest parent (`/roles/:id` for `/roles/:id/permissions`). A
 * resource the UI never read is read first. A `412` means someone else changed
 * it since: `onStale` refreshes what's on screen and tells the user.
 */
const etags = new Map<string, string>();
const installed = new WeakSet<AxiosInstance>();

// Uploads take If-Match only to guard an overwrite, and SCIM is not core's API.
const SKIP = [
  /\/files\/buckets\/[^/]+\/objects\/(?!by-id\/)/,
  /\/multipart\/[^/]+\/parts\//,
  /^\/scim\//,
];

const pathOf = (instance: AxiosInstance, config: InternalAxiosRequestConfig) =>
  new URL(instance.getUri(config), "http://ui").pathname.replace(/\/$/, "");

const known = (path: string): string | undefined => {
  for (let p = path; p.includes("/"); p = p.slice(0, p.lastIndexOf("/"))) {
    const etag = etags.get(p);
    if (etag) return etag;
  }
  return undefined;
};

export const installEtags = (
  instance: AxiosInstance,
  onStale: () => void
): void => {
  if (installed.has(instance)) return;
  installed.add(instance);

  instance.interceptors.request.use(async (config) => {
    const method = config.method?.toLowerCase();
    if (method !== "patch" && method !== "put") return config;
    if (config.headers.has("If-Match")) return config;
    const path = pathOf(instance, config);
    if (SKIP.some((re) => re.test(path))) return config;
    let etag = known(path);
    // Never read: read it (the update's own URL, then its parent's), relative
    // to the client's base URL like the update itself.
    const url = (config.url ?? "").split("?")[0].replace(/\/$/, "");
    for (const candidate of [url, url.slice(0, url.lastIndexOf("/"))]) {
      if (etag || !candidate) break;
      const res = await instance.get(candidate).catch(() => null);
      etag = (res?.headers.etag as string | undefined) ?? known(path);
    }
    // Without one the update is refused with 428, which the caller reports.
    if (etag) config.headers.set("If-Match", etag);
    return config;
  });

  instance.interceptors.response.use(
    (res) => {
      const etag = res.headers.etag as string | undefined;
      if (etag && res.config) etags.set(pathOf(instance, res.config), etag);
      return res;
    },
    (error: unknown) => {
      if (isAxiosError(error) && error.response?.status === 412) onStale();
      return Promise.reject(error);
    }
  );
};

/** Forgets every remembered ETag (on sign-out). */
export const clearEtags = (): void => etags.clear();
