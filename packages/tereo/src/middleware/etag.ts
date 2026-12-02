import type { Request, RequestHandler, Response } from "express";
import { etagOf, requireIfMatch } from "../utils/etag.js";
import { logger } from "../utils/logger.js";
import env from "../env.js";
import {
  onBeforeCommit,
  prisma,
  type Prisma,
  withDbClient,
} from "../utils/db/prisma.js";
import {
  PreconditionFailedError,
  PreconditionRequiredError,
} from "../utils/errors.js";

/**
 * What a resource's ETag is computed over, from the representation its `GET`
 * returns: all of it by default. A resource may leave out fields that change
 * without anyone editing it (a sync's counters), or add a child set its `GET`
 * doesn't show but an update of it changes (a user's roles). Database reads
 * here run on the update's transaction during its check.
 */
export type VersionOf = (representation: unknown, req: Request) => unknown;

const whole: VersionOf = (representation) => representation;

/** The ETag of `representation` as `version` sees it. */
const etagFor = async (
  version: VersionOf,
  representation: unknown,
  req: Request
): Promise<string> => etagOf(await version(representation, req));

/**
 * Sends a resource GET's `200` with the ETag of `version` of the JSON it
 * returns; give the resource's updates' `ifMatch` the same `version`.
 */
export const withEtagOf = (version: VersionOf): RequestHandler =>
  function withEtag(req, res, next) {
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      res.json = json;
      if (res.statusCode !== 200) return json(body);
      etagFor(version, body, req).then(
        (etag) => {
          res.setHeader("ETag", etag);
          json(body);
        },
        (err: unknown) => {
          logger.error({ err }, "Could not compute an ETag");
          json(body);
        }
      );
      return res;
    };
    next();
  };

/** Sends a resource GET's `200` with the ETag of the JSON it returns. */
export const withEtag = withEtagOf(whole);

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
 * Sends a child set's `GET` (a user's or group's roles) with the ETag of the
 * parent that `read` and `version` give its own `GET`: `list` and the parent
 * read run in one snapshot (a repeatable-read transaction), so the ETag is
 * the version of the parent holding the set the response shows. An editor of
 * the set sends the two together.
 */
export const withParentEtag = async <T>(
  req: Request,
  res: Response,
  read: RequestHandler,
  version: VersionOf,
  list: () => Promise<T>
): Promise<T> => {
  const { listed, etag } = await prisma.$transaction(
    (tx) =>
      withDbClient(tx, async () => {
        const listed = await list();
        const parent = await representation(read, req);
        return { listed, etag: await etagFor(version, parent, req) };
      }),
    { isolationLevel: "RepeatableRead" }
  );
  res.setHeader("ETag", etag);
  return listed;
};

interface Precondition {
  header: string | undefined;
  read: RequestHandler;
  version: VersionOf;
  creates: boolean;
  unreadableSkips: boolean;
  checked: boolean;
  /** The ETag of what the update wrote, read in its transaction. */
  etag?: string;
}

const preconditions = new WeakMap<Request, Precondition>();

/**
 * An update that requires `If-Match` with the current ETag of the resource
 * `read` returns (the update's own resource, or the parent a sub-collection
 * belongs to). Both the `428` for a missing or `*` header and the comparison
 * (`412`) are the update's own, in `assertIfMatch`: after the controller's
 * own permission checks, so a caller who may not update gets `403` first, and
 * inside its transaction with the row locked. The response carries the ETag
 * of what the update wrote, read in its transaction just before it commits;
 * a response without one (the read failed, or the transaction was not
 * started with `prisma.$transaction(fn)`) carries none rather than a version
 * someone else may have written since.
 *
 * Any update also takes `If-None-Match: *` instead (RFC 9110): only while
 * nothing exists, `412` once something does. A `PUT` that `creates` needs it
 * to create: there, an `If-Match` naming a version that is gone is `412`
 * rather than a new resource in its place.
 *
 * A `403` from `read` is the update's `403`, unless the route opts into
 * `unreadableSkips`: an update a caller may make without being allowed to
 * read the resource, checked by the rest of its guard alone.
 */
export const ifMatch = (
  read: RequestHandler,
  version: VersionOf = whole,
  {
    creates = false,
    unreadableSkips = false,
  }: { creates?: boolean; unreadableSkips?: boolean } = {}
): RequestHandler =>
  function requireCurrentEtag(req, res, next) {
    const header = req.header("If-Match");
    const precondition: Precondition = {
      header,
      read,
      version,
      creates,
      unreadableSkips,
      checked: false,
    };
    preconditions.set(req, precondition);
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      res.json = json;
      if (res.statusCode >= 300) return json(body);
      if (!precondition.checked) {
        // An update routed through `ifMatch` that never called
        // `assertIfMatch` wrote without comparing.
        logger.error({ route: req.originalUrl }, "If-Match was not checked");
        if (env.NODE_ENV !== "production") {
          res.status(500);
          return json({ error: "if_match_not_checked" });
        }
      }
      if (precondition.etag) res.setHeader("ETag", precondition.etag);
      return json(body);
    };
    next();
  };

/**
 * An update's `If-Match` check, inside its transaction, once the caller is
 * known to be allowed: no `If-Match` (or `*`) and no `If-None-Match: *` is
 * `428`, before anything is locked. Then `lock` takes the row lock (e.g.
 * `lockRow`) on the resource the route's
 * `ifMatch(read)` reads, then the representation `read` returns is compared
 * with `If-Match` and a stale one is `412` before anything is written. With
 * the row locked, a writer of that row (another update, SCIM, provisioning, a
 * direct write) waits for this transaction, so the representation read is the
 * one the update changes. `read` runs on `tx` (`withDbClient`): the check
 * takes no second connection while the transaction holds its own.
 *
 * When `read` finds nothing (`404`), there is no version to match: the
 * update decides itself (its own `404`, or a `PUT` that creates under
 * `If-None-Match: *`). A `403` from `read` is thrown, unless the route set
 * `unreadableSkips`. Returns what `lock` returned; outside an `ifMatch`
 * route only `lock` runs.
 */
export const assertIfMatch = async <T>(
  req: Request,
  tx: Prisma.TransactionClient,
  lock: () => Promise<T>
): Promise<T> => {
  const precondition = preconditions.get(req);
  if (!precondition) return lock();
  const { header } = precondition;
  const createOnly = req.header("If-None-Match")?.trim() === "*";
  const named = header !== undefined && header.trim() !== "*";
  if (!named && !createOnly) throw new PreconditionRequiredError();
  const locked = await lock();
  const current = await withDbClient(tx, async () => {
    const shown = await representation(precondition.read, req).catch(
      (err: unknown) => {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404) return ABSENT;
        if (status === 403 && precondition.unreadableSkips) return UNREADABLE;
        throw err;
      }
    );
    return typeof shown === "symbol"
      ? shown
      : etagFor(precondition.version, shown, req);
  });
  if (typeof current === "string") {
    if (named) requireIfMatch(header, current);
    if (createOnly) {
      throw new PreconditionFailedError(
        "The resource exists; send If-Match with its ETag to update it"
      );
    }
  } else if (current === ABSENT && precondition.creates && !createOnly) {
    // The version named is gone: a PUT must not create in its place.
    throw new PreconditionFailedError(
      "The resource no longer exists; send If-None-Match: * to create it"
    );
  }
  precondition.checked = true;
  onBeforeCommit(tx, () =>
    withDbClient(tx, async () => {
      try {
        const written = await representation(precondition.read, req);
        precondition.etag = await etagFor(precondition.version, written, req);
      } catch {
        // No ETag on the response rather than one read outside the update.
      }
    })
  );
  return locked;
};

const ABSENT = Symbol("absent");
const UNREADABLE = Symbol("unreadable");

/**
 * Locks the rows of `table` (schema-qualified, quoted: `"files"."buckets"`)
 * whose `column` is `value` against other writers, for the rest of `tx`.
 * `NO KEY UPDATE`, the lock an `UPDATE` of non-key columns takes: a plain
 * `FOR UPDATE` would also block inserts whose foreign key references the row
 * (a refresh token of an organization being deactivated), which deadlocks
 * when the update then waits on a lock that insert's transaction holds.
 */
export const lockRow = (
  tx: Prisma.TransactionClient,
  table: `"${string}"."${string}"`,
  value: string,
  column = "id"
): Promise<unknown> =>
  tx.$queryRawUnsafe(
    `SELECT 1 FROM ${table} WHERE "${column}" = $1 FOR NO KEY UPDATE`,
    value
  );
