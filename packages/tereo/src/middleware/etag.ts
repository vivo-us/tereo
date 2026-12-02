import type { NextFunction, Request, RequestHandler, Response } from "express";
import { withExclusiveClaim } from "../utils/idempotency.js";
import { etagOf, requireIfMatch } from "../utils/etag.js";
import {
  PreconditionFailedError,
  PreconditionRequiredError,
} from "../utils/errors.js";

/** Sends a resource GET's `200` with the ETag of the JSON it returns. */
export function withEtag(_req: Request, res: Response, next: NextFunction) {
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    if (res.statusCode === 200) res.setHeader("ETag", etagOf(body));
    return json(body);
  };
  next();
}

/**
 * What `read` would send for this request, without sending it: the
 * resource's current representation, whose ETag an update must match.
 */
const representation = (read: RequestHandler, req: Request): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const stub: { statusCode: number } & Record<string, unknown> = {
      statusCode: 200,
      locals: {},
      status(code: number) {
        stub.statusCode = code;
        return stub;
      },
      setHeader: () => stub,
      set: () => stub,
      getHeader: () => undefined,
      json: (body: unknown) => resolve(body),
      send: (body: unknown) => resolve(body),
    };
    Promise.resolve(read(req, stub as unknown as Response, reject)).catch(
      reject
    );
  });

/**
 * An update that requires `If-Match` with the current ETag of the resource
 * `read` returns (the update's own resource, or the parent a sub-collection
 * belongs to): missing is `428`, stale `412`. The check and the update run
 * holding a claim on that resource, so of two updates sent with the same
 * ETag one succeeds and the other gets `412`. The response carries the new
 * ETag.
 */
export const ifMatch = (read: RequestHandler): RequestHandler =>
  async function requireCurrentEtag(req, res, next) {
    const ifMatchHeader = req.header("If-Match");
    if (ifMatchHeader === undefined) throw new PreconditionRequiredError();
    const lock = `etag:${read.name}:${JSON.stringify(req.params)}`;
    await withExclusiveClaim(
      lock,
      () =>
        new PreconditionFailedError(
          "The resource is being changed by another request; fetch it again and retry"
        ),
      async () => {
        requireIfMatch(ifMatchHeader, etagOf(await representation(read, req)));
        await new Promise<void>((resolve) => {
          const json = res.json.bind(res);
          res.json = (body: unknown) => {
            res.json = json;
            if (res.statusCode >= 300) {
              json(body);
              return res;
            }
            representation(read, req).then(
              (current) => {
                res.setHeader("ETag", etagOf(current));
                json(body);
              },
              () => json(body)
            );
            return res;
          };
          res.once("close", () => resolve());
          next();
        });
      }
    );
  };
