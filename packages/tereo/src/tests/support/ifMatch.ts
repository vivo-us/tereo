import axios, { type AxiosInstance } from "axios";

/**
 * Updates require `If-Match`. Tests that aren't about it send `*` (any current
 * version), which this adds to PATCH and PUT requests on core's own API when
 * the test set no `If-Match`; `If-Match: omit` sends none, for the `428`
 * tests. SCIM, object and part uploads keep their own rules and are left as
 * sent. Tests about ETags send real ones (`withIfMatch` in `support/etag.ts`).
 */
const covered = (method: string | undefined, url: string): boolean => {
  if (!method || !/^(patch|put)$/i.test(method)) return false;
  const path = new URL(url, "http://x").pathname;
  return (
    path.startsWith("/v1/") &&
    !/^\/v1\/files\/buckets\/[^/]+\/objects\/(?!by-id\/)/.test(path) &&
    !/\/multipart\/[^/]+\/parts\//.test(path)
  );
};

const resolve = (headers: Headers, method: string | undefined, url: string) => {
  if (headers.get("If-Match") === "omit") headers.delete("If-Match");
  else if (!headers.has("If-Match") && covered(method, url)) {
    headers.set("If-Match", "*");
  }
};

const intercept = (instance: AxiosInstance) =>
  instance.interceptors.request.use((config) => {
    const url = axios.getUri(config);
    const current = config.headers.get("If-Match");
    if (current === "omit") config.headers.delete("If-Match");
    else if (current == null && covered(config.method, url)) {
      config.headers.set("If-Match", "*");
    }
    return config;
  });

export const installIfMatchDefault = (): void => {
  intercept(axios);
  const create = axios.create.bind(axios);
  axios.create = ((config) => {
    const instance = create(config);
    intercept(instance);
    return instance;
  }) as typeof axios.create;

  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    const before = headers.get("If-Match");
    resolve(headers, method, url);
    if (headers.get("If-Match") === before) return realFetch(input, init);
    return realFetch(input, { ...init, headers });
  };
};
