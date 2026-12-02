import { BASE_URL } from "./auth/constants.js";

/** Reads `path` and returns the `If-Match` header naming its current ETag. */
export const withIfMatch = async (
  path: string,
  token: string
): Promise<Record<string, string>> => {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const etag = res.headers.get("etag");
  if (!res.ok || !etag) {
    throw new Error(`GET ${path} gave ${res.status} without an ETag`);
  }
  return { "If-Match": etag };
};
