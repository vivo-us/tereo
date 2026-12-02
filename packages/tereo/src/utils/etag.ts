import { ifMatchPasses, parseEntityTagList } from "./conditionalRequests.js";
import { createHash } from "node:crypto";
import type { Response } from "express";
import {
  PreconditionFailedError,
  PreconditionRequiredError,
} from "./errors.js";

/**
 * A strong ETag for the representation the API returns, so any change a
 * client can see changes the tag. Keys are sorted, so field order doesn't.
 */
export const etagOf = (representation: unknown): string =>
  `"${createHash("sha256")
    .update(stableJson(representation))
    .digest("base64url")
    .slice(0, 27)}"`;

const stableJson = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0
          )
        )
      : v
  );

/**
 * An update's precondition: `If-Match` must name the current ETag. Missing or
 * `*` is `428` (an update must say which version it changes), a stale tag
 * `412`. Strong comparison.
 */
export const requireIfMatch = (
  ifMatch: string | undefined,
  currentEtag: string
): void => {
  const list = parseEntityTagList(ifMatch);
  if (list === null || list === "*") throw new PreconditionRequiredError();
  if (!ifMatchPasses(list, currentEtag.slice(1, -1))) {
    throw new PreconditionFailedError(
      "The resource has changed since it was read; fetch it again and retry"
    );
  }
};

/** Sends `representation` as JSON with its ETag. */
export const sendWithEtag = (
  res: Response,
  representation: unknown,
  status = 200
): void => {
  res.setHeader("ETag", etagOf(representation));
  res.status(status).json(representation);
};
