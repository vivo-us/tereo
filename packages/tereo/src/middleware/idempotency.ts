import { canonicalJson, withIdempotency } from "../utils/idempotency.js";
import type { NextFunction, Request, Response } from "express";
import { BadRequestError } from "../utils/errors.js";
import { validateUser } from "./auth.js";
import { createHash } from "node:crypto";

const KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

/** Thrown inside the claim so a 5xx response is released, not stored. */
class NotStored extends Error {}

/**
 * `Idempotency-Key` on a signed-in `POST`. Without the header the request runs
 * as usual. With it, the first request runs and its response (any status
 * below 500) is stored for 24 hours under the caller and key; a repeat with
 * the same method, URL and body gets that response again with
 * `Idempotent-Replayed: true`, a repeat with anything else
 * `409 idempotency_key_reused`, and one sent while the first still runs
 * `409 idempotency_key_in_progress`.
 *
 * The response is stored after the handler, outside its transaction: a crash
 * between the two lets a retry run the request again.
 */
export function idempotent(req: Request, res: Response, next: NextFunction) {
  const key = req.header("Idempotency-Key");
  if (key === undefined) return next();
  if (!KEY_PATTERN.test(key)) {
    throw new BadRequestError(
      "invalid_idempotency_key",
      "Idempotency-Key must be 1 to 255 visible ASCII characters"
    );
  }
  const { userId } = validateUser(req);
  const requestHash = createHash("sha256")
    .update(canonicalJson([req.method, req.originalUrl, req.body ?? null]))
    .digest("hex");

  let send: (() => void) | undefined;
  withIdempotency<unknown>(
    { scope: `http:${userId}`, key, requestHash, userId },
    () =>
      new Promise((resolve, reject) => {
        const json = res.json.bind(res);
        res.json = (body: unknown) => {
          res.json = json;
          send = () => json(body);
          if (res.statusCode >= 500) reject(new NotStored());
          else resolve({ status: res.statusCode, body });
          return res;
        };
        // A response sent without `res.json` (a 204 `end()`) is stored
        // without a body; one the client abandoned is not stored.
        res.once("finish", () =>
          res.statusCode >= 500
            ? reject(new NotStored())
            : resolve({ status: res.statusCode, body: null })
        );
        res.once("close", () => reject(new NotStored()));
        next();
      })
  ).then(
    (result) => {
      if (!result.replayed) return send?.();
      res.setHeader("Idempotent-Replayed", "true");
      res.status(result.status).json(result.body);
    },
    (err: unknown) => (err instanceof NotStored ? send?.() : next(err))
  );
}
