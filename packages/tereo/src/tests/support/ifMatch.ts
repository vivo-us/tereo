import axios, { type AxiosInstance } from "axios";

/**
 * Updates require `If-Match` with the resource's current ETag. Tests that
 * aren't about it get one added here: a PATCH or PUT on core's own API with no
 * `If-Match` first reads the resource the route checks (its own URL, or its
 * parent's for a sub-resource such as a role's permissions) with the same
 * credentials and sends the ETag it returned, or `If-None-Match: *` when there
 * is none yet. `If-Match: omit` sends neither, for the `428`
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

/**
 * The resource whose ETag an update to `path` is checked against: the
 * update's own, or for a sub-resource such as a role's permissions the parent
 * the route's `ifMatch(read)` reads.
 */
const checkedPath = (path: string): string => {
  const trimmed = path.replace(/\/$/, "");
  if (/\/scim\/release$/.test(trimmed)) {
    return trimmed.replace(/\/scim\/release$/, "");
  }
  return /\/(roles|permissions|audiences|reports-to|owner)$/.test(trimmed)
    ? trimmed.replace(/\/[^/]+$/, "")
    : trimmed;
};

/**
 * The current ETag of the resource an update to `url` is checked against,
 * `null` when there is none (404), `undefined` when it can't be read.
 */
const currentEtag = async (
  url: string,
  headers: Headers
): Promise<string | null | undefined> => {
  const target = new URL(url);
  target.search = "";
  target.pathname = checkedPath(target.pathname);
  const auth = new Headers();
  for (const name of ["authorization", "x-organization-id", "cookie"]) {
    const value = headers.get(name);
    if (value) auth.set(name, value);
  }
  const res = await realFetch(target, { headers: auth });
  const etag = res.headers.get("etag");
  await res.body?.cancel();
  if (res.status === 404) return null;
  return res.ok && etag ? etag : undefined;
};

const resolve = async (
  headers: Headers,
  method: string | undefined,
  url: string
): Promise<void> => {
  if (headers.get("If-Match") === "omit") headers.delete("If-Match");
  else if (
    !headers.has("If-Match") &&
    !headers.has("If-None-Match") &&
    covered(method, url)
  ) {
    const etag = await currentEtag(url, headers);
    // Nothing there yet: create only if still absent (a PUT that creates; any
    // other update gets its own 404). A resource the caller can't read has no
    // ETag to send; any tag gets the update's own answer.
    if (etag === null) headers.set("If-None-Match", "*");
    else headers.set("If-Match", etag ?? '"unreadable"');
  }
};

const intercept = (instance: AxiosInstance) =>
  instance.interceptors.request.use(async (config) => {
    const url = axios.getUri(config);
    const headers = new Headers();
    for (const [name, value] of Object.entries(config.headers.toJSON())) {
      if (typeof value === "string") headers.set(name, value);
    }
    await resolve(headers, config.method, url);
    for (const name of ["If-Match", "If-None-Match"]) {
      const value = headers.get(name);
      if (value === null) config.headers.delete(name);
      else config.headers.set(name, value);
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

  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    const before = [headers.get("If-Match"), headers.get("If-None-Match")];
    await resolve(headers, method, url);
    if (
      headers.get("If-Match") === before[0] &&
      headers.get("If-None-Match") === before[1]
    ) {
      return realFetch(input, init);
    }
    return realFetch(input, { ...init, headers });
  };
};
