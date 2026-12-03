import { sendError, UriTooLongError } from "../utils/errors.js";
import type { NextFunction, Request, Response } from "express";
import { logger } from "../utils/logger.js";

// Bytes of the request path as sent, percent-encoding included. The longest
// path a route accepts is an audit entity id (500 characters, each up to 3
// UTF-8 bytes, each byte percent-encoded); an object key is ASCII and at most
// 1024 characters.
export const MAX_PATH_BYTES = 8 * 1024;

// Bytes of the query string as sent, without the `?`. List filters can run
// long: 20 clauses of 500 characters per filter, or 100 values in an `in`,
// each fully percent-encoded, and /oauth/authorize parameters are legal too.
// Twice the 20-clause worst case of one filter is still well inside; Node's
// 200 KiB header limit alone would let a request carry three times this.
export const MAX_QUERY_BYTES = 64 * 1024;

/**
 * Refuses an over-long path or query string with `414 uri_too_long` before anything else
 * reads it: Node's header limit would otherwise let every later middleware
 * and route walk a URL that long. Answered here rather than thrown, because
 * the error handler logs the path.
 */
export const uriLength = (req: Request, res: Response, next: NextFunction) => {
  const url = req.url;
  const queryAt = url.indexOf("?");
  const pathBytes = Buffer.byteLength(
    queryAt === -1 ? url : url.slice(0, queryAt)
  );
  const queryBytes =
    queryAt === -1 ? 0 : Buffer.byteLength(url.slice(queryAt + 1));
  if (pathBytes <= MAX_PATH_BYTES && queryBytes <= MAX_QUERY_BYTES) {
    next();
    return;
  }
  logger.warn(
    { method: req.method, pathBytes, queryBytes, status: 414 },
    "Request URL too long"
  );
  sendError(res, new UriTooLongError());
};
