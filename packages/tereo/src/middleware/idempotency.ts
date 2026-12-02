import { canonicalJson, withIdempotency } from "../utils/idempotency.js";
import type { NextFunction, Request, Response } from "express";
import { createHash, createHmac } from "node:crypto";
import { requestHashKey } from "../utils/keys.js";
import { logger } from "../utils/logger.js";
import { validateUser } from "./auth.js";
import {
  BadRequestError,
  IdempotencyResponseNotStoredError,
} from "../utils/errors.js";

const KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

/** The headers a replay sends again with the stored status and body. */
const REPLAYED_HEADERS = ["content-type", "location", "etag"];

/**
 * Answers that hold for now, not for the request: who the caller is or what
 * they may do (401, 403), a timeout (408), a conflict with the current state
 * (409: a lock, a duplicate, a state that moves on), too early (425), too
 * many (429). Like a 5xx, none of them changed anything, and each may go
 * otherwise on a retry, so the claim is released and nothing is stored.
 */
const TRANSIENT = new Set([401, 403, 408, 409, 425, 429]);

const isStored = (status: number) => status < 500 && !TRANSIENT.has(status);

/**
 * How long a handler may run on after its client has gone before its claim
 * is released without a stored response: only a handler that never answers.
 */
const ABANDONED_HANDLER_MS = 5 * 60_000;

/** A response as stored under an `http:` scope. */
interface StoredResponse {
  headers: Record<string, string>;
  /** The JSON body, parsed; null for an empty or non-JSON one. */
  json: unknown;
  /** A non-JSON body, base64. */
  base64?: string;
}

/** Thrown inside the claim so a response is released, not stored. */
class NotStored extends Error {}

const sha256 = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");

const hasBody = (req: Request) =>
  Number(req.header("Content-Length") ?? 0) > 0 ||
  req.header("Transfer-Encoding") !== undefined;

type UploadedFile = {
  fieldname: string;
  originalname: string;
  mimetype: string;
  buffer?: Buffer;
};

const filesOf = (req: Request): UploadedFile[] => {
  const { file, files } = req as Request & {
    file?: UploadedFile;
    files?: UploadedFile[] | Record<string, UploadedFile[]>;
  };
  return [
    ...(file ? [file] : []),
    ...(Array.isArray(files) ? files : Object.values(files ?? {}).flat()),
  ];
};

/**
 * What a repeat must match: method, URL, organization header and body, as an
 * HMAC under a server key (`requestHashKey`), so a stored hash of a body
 * holding a password can't be checked against guesses. A
 * `multipart/form-data` body counts by its fields and each file's name, type
 * and content (multer's memory storage, which runs before this middleware).
 * A body no parser has read cannot be compared, so a key on one is refused.
 */
const hashRequest = (req: Request): string => {
  const files = filesOf(req);
  if (
    req.body === undefined &&
    files.length === 0 &&
    hasBody(req) &&
    !req.readableEnded
  ) {
    throw new BadRequestError(
      "idempotency_unsupported_body",
      "Idempotency-Key needs a JSON or multipart/form-data body on this route"
    );
  }
  return createHmac("sha256", requestHashKey())
    .update(
      canonicalJson([
        req.method,
        req.originalUrl,
        req.header("X-Organization-ID") ?? null,
        req.body ?? null,
        files.map((f) => [
          f.fieldname,
          f.originalname,
          f.mimetype,
          f.buffer ? sha256(f.buffer) : null,
        ]),
      ])
    )
    .digest("hex");
};

const toStored = (res: Response, body: Buffer): StoredResponse => {
  const headers: Record<string, string> = {};
  for (const name of REPLAYED_HEADERS) {
    const value = res.getHeader(name);
    if (value !== undefined) headers[name] = String(value);
  }
  if (body.length === 0) return { headers, json: null };
  if (/\bjson\b/i.test(headers["content-type"] ?? "")) {
    try {
      return { headers, json: JSON.parse(body.toString("utf8")) };
    } catch {
      // Stored as bytes below.
    }
  }
  return { headers, json: null, base64: body.toString("base64") };
};

const replay = (res: Response, status: number, stored: StoredResponse) => {
  for (const [name, value] of Object.entries(stored.headers ?? {})) {
    res.setHeader(name, value);
  }
  res.setHeader("Idempotent-Replayed", "true");
  res.status(status);
  if (stored.base64 !== undefined) {
    res.end(Buffer.from(stored.base64, "base64"));
  } else if (stored.json === null || stored.json === undefined) {
    res.end();
  } else {
    res.end(JSON.stringify(stored.json));
  }
};

const chunkToBuffer = (chunk: unknown, encoding?: unknown): Buffer =>
  Buffer.isBuffer(chunk)
    ? chunk
    : typeof chunk === "string"
      ? Buffer.from(chunk, (encoding as BufferEncoding) ?? "utf8")
      : Buffer.from(chunk as Uint8Array);

function runIdempotent(
  storeSuccess: boolean,
  req: Request,
  res: Response,
  next: NextFunction
) {
  const key = req.header("Idempotency-Key");
  if (key === undefined) return next();
  if (!KEY_PATTERN.test(key)) {
    throw new BadRequestError(
      "invalid_idempotency_key",
      "Idempotency-Key must be 1 to 255 visible ASCII characters"
    );
  }
  const { userId } = validateUser(req);
  const requestHash = hashRequest(req);

  const write = res.write.bind(res);
  const end = res.end.bind(res);
  let flush: (() => void) | undefined;

  withIdempotency<StoredResponse | null>(
    { scope: `http:${userId}`, key, requestHash, userId },
    () =>
      new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown) => {
          chunks.push(chunkToBuffer(chunk, encoding));
          const done = typeof encoding === "function" ? encoding : cb;
          if (typeof done === "function") done();
          return true;
        }) as Response["write"];
        res.end = ((chunk?: unknown, encoding?: unknown) => {
          if (chunk !== undefined && typeof chunk !== "function") {
            chunks.push(chunkToBuffer(chunk, encoding));
          }
          res.write = write;
          res.end = end;
          const body = Buffer.concat(chunks);
          flush = () => end(body);
          clearTimeout(abandoned);
          if (!isStored(res.statusCode)) reject(new NotStored());
          else if (!storeSuccess && res.statusCode < 400) {
            resolve({ status: res.statusCode, body: null });
          } else resolve({ status: res.statusCode, body: toStored(res, body) });
          return res;
        }) as Response["end"];
        let abandoned: NodeJS.Timeout | undefined;
        res.once("close", () => {
          if (flush) return;
          abandoned = setTimeout(() => {
            logger.warn(
              { key, route: req.originalUrl },
              "Idempotent handler never answered its departed client; claim released"
            );
            reject(new NotStored());
          }, ABANDONED_HANDLER_MS);
          abandoned.unref();
        });
        next();
      })
  ).then(
    (result) => {
      if (!result.replayed) return flush?.();
      if (result.body === null) {
        return next(new IdempotencyResponseNotStoredError());
      }
      replay(res, result.status, result.body);
    },
    (err: unknown) => (err instanceof NotStored ? flush?.() : next(err))
  );
}

/**
 * `Idempotency-Key` on a signed-in `POST`. Without the header the request runs
 * as usual. With it, the first request runs and its response (with its body
 * and its `Content-Type`, `Location` and `ETag`) is stored for 24 hours under the caller and key; a repeat
 * with the same method, URL, `X-Organization-ID` and body gets that response
 * again with `Idempotent-Replayed: true`, a repeat with anything else
 * `409 idempotency_key_reused`, and one sent while the first still runs
 * `409 idempotency_key_in_progress`. A 5xx, or an answer that holds only for
 * now (401, 403, 408, 409, 425, 429), is sent and not stored: the claim is
 * released, and a retry with the key runs the request again.
 *
 * The claim is held until the handler answers, whether or not its client is
 * still there, and the answer is stored either way: a client that timed out
 * retries into the stored response, never a second run. The response is
 * held back until it is stored, and stored outside the handler's
 * transaction: a crash between the two lets a retry run the request again.
 */
export function idempotent(req: Request, res: Response, next: NextFunction) {
  runIdempotent(true, req, res, next);
}

/**
 * `idempotent` for a route whose success response holds a secret (a client
 * secret, a token, recovery codes, a signed URL): that response is sent once
 * and never stored. Its record keeps only the claim, the request's hash and
 * the status, so a repeat of the same request after it succeeded is
 * `409 idempotency_response_not_stored` rather than a second run or a replay;
 * a 4xx answer, which holds no secret, is stored (or released) as usual.
 */
export function idempotentNoStore(
  req: Request,
  res: Response,
  next: NextFunction
) {
  runIdempotent(false, req, res, next);
}
