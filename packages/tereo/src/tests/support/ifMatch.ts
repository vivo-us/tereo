import axios, { type AxiosInstance } from "axios";

/**
 * Updates require `If-Match` with the resource's current ETag. Tests that
 * aren't about it get one added here: a PATCH or PUT on core's own API with no
 * `If-Match` first reads the resource (its own URL, then its parent's for a
 * sub-collection such as a role's permissions) with the same credentials and
 * sends the ETag it returned. `If-Match: omit` sends none, for the `428`
 * tests. SCIM, object and part uploads keep their own rules.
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

let realFetch: typeof fetch = globalThis.fetch;

/** The current ETag of the resource an update to `url` changes. */
const currentEtag = async (
  url: string,
  headers: Headers
): Promise<string | undefined> => {
  const target = new URL(url);
  target.search = "";
  const parent = new URL(target);
  parent.pathname = target.pathname.replace(/\/[^/]+\/?$/, "");
  const auth = new Headers();
  for (const name of ["authorization", "x-organization-id", "cookie"]) {
    const value = headers.get(name);
    if (value) auth.set(name, value);
  }
  for (const candidate of [target, parent]) {
    const res = await realFetch(candidate, { headers: auth });
    const etag = res.headers.get("etag");
    await res.body?.cancel();
    if (res.ok && etag) return etag;
  }
  return undefined;
};

const resolve = async (
  headers: Headers,
  method: string | undefined,
  url: string
): Promise<void> => {
  if (headers.get("If-Match") === "omit") headers.delete("If-Match");
  else if (!headers.has("If-Match") && covered(method, url)) {
    const etag = await currentEtag(url, headers);
    if (etag) headers.set("If-Match", etag);
  }
};

const intercept = (instance: AxiosInstance) =>
  instance.interceptors.request.use(async (config) => {
    const url = axios.getUri(config);
    const headers = new Headers();
    for (const [name, value] of Object.entries(config.headers.toJSON())) {
      if (typeof value === "string") headers.set(name, value);
    }
    const before = headers.get("If-Match");
    await resolve(headers, config.method, url);
    const after = headers.get("If-Match");
    if (after === null) config.headers.delete("If-Match");
    else if (after !== before) config.headers.set("If-Match", after);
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

  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    const before = headers.get("If-Match");
    await resolve(headers, method, url);
    if (headers.get("If-Match") === before) return realFetch(input, init);
    return realFetch(input, { ...init, headers });
  };
};
