import { expect, vi } from "vitest";

/** Stands in for `@/lib/auth`: tests set `permissions` and script `axios`. */
export const authMock = {
  permissions: [] as string[],
  /** The viewer's memberships, as userinfo lists them. */
  organizations: [] as {
    id: string;
    name: string;
    slug: string;
    memberRole: string;
  }[],
  axios: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
};

/**
 * The ETag a scripted `GET` answers with when the test sets none: like core's,
 * it changes with the body.
 */
export const testEtagOf = (data: unknown): string => {
  let h = 0;
  for (const c of JSON.stringify(data) ?? "") {
    h = (h * 31 + c.charCodeAt(0)) | 0;
  }
  return `"t${(h >>> 0).toString(16)}"`;
};

/** The request config of an update sending `If-Match` (any ETag unless given). */
export const sentIfMatch = (etag?: string) =>
  expect.objectContaining({
    headers: { "If-Match": etag ?? expect.any(String) },
  }) as { headers: Record<string, string> };

/**
 * `authMock.axios`, with core's `ETag` on every `GET` whose scripted response
 * has no headers: detail reads carry one, and updates send it.
 */
const client = {
  post: (...args: unknown[]) => authMock.axios.post(...args),
  patch: (...args: unknown[]) => authMock.axios.patch(...args),
  put: (...args: unknown[]) => authMock.axios.put(...args),
  delete: (...args: unknown[]) => authMock.axios.delete(...args),
  get: async (...args: unknown[]) => {
    const res = (await authMock.axios.get(...args)) as
      { data?: unknown; headers?: unknown } | undefined;
    return res && !res.headers
      ? { ...res, headers: { etag: testEtagOf(res.data) } }
      : res;
  },
};

export const mockAuthModule = () => ({
  useAuth: () => ({
    hasPermission: (p: string) =>
      authMock.permissions.includes(p) ||
      authMock.permissions.includes("tereo.admin"),
    organizations: authMock.organizations,
  }),
  useAxios: () => client,
  usePublicAxios: () => ({ get: vi.fn() }),
});
