// @module-tag int
// @module-tag platform
import type { NextFunction, Request, Response } from "express";
import { errorHandler } from "../../../utils/errors.js";
import { describe, it, expect, vi } from "vitest";
import { Pool } from "pg";
import {
  onBeforeCommit,
  poolConfig,
  prisma,
  withStatementTimeout,
} from "../../../utils/db/prisma.js";

describe("poolConfig", () => {
  it("is UTC whatever the server's default", async () => {
    const [{ current_database: database }] = await prisma.$queryRaw<
      { current_database: string }[]
    >`SELECT current_database()`;
    const showTimezone = async (pool: Pool) => {
      try {
        const { rows } = await pool.query<{ TimeZone: string }>(
          "SHOW timezone"
        );
        return rows[0].TimeZone;
      } finally {
        await pool.end();
      }
    };

    await prisma.$executeRawUnsafe(
      `ALTER DATABASE "${database}" SET timezone = 'America/New_York'`
    );
    try {
      expect(
        await showTimezone(
          new Pool({ connectionString: poolConfig.connectionString, max: 1 })
        )
      ).toBe("America/New_York");
      expect(
        await showTimezone(new Pool({ ...poolConfig, min: 0, max: 1 }))
      ).toBe("UTC");
    } finally {
      await prisma.$executeRawUnsafe(
        `ALTER DATABASE "${database}" RESET timezone`
      );
    }
  });
});

const showStatementTimeout = async (
  client: Pick<typeof prisma, "$queryRaw">
): Promise<string> => {
  const [{ statement_timeout }] = await client.$queryRaw<
    { statement_timeout: string }[]
  >`SHOW statement_timeout`;
  return statement_timeout;
};

/** What the error handler answers `err` with. */
const answered = (err: unknown) => {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
    setHeader: vi.fn(),
    removeHeader: vi.fn(),
  };
  res.status.mockReturnValue(res);
  errorHandler(
    err as Error,
    {} as Request,
    res as unknown as Response,
    vi.fn() as NextFunction
  );
  return {
    status: res.status.mock.calls[0][0] as number,
    body: res.json.mock.calls[0][0] as Record<string, unknown>,
    headers: Object.fromEntries(res.setHeader.mock.calls),
  };
};

describe("statement timeouts", () => {
  it("gives every connection the default statement_timeout", async () => {
    expect(await showStatementTimeout(prisma)).toBe("30s");
    const probe = new Pool({ ...poolConfig, min: 0, max: 1 });
    try {
      const { rows } = await probe.query<{ statement_timeout: string }>(
        "SHOW statement_timeout"
      );
      expect(rows[0].statement_timeout).toBe("30s");
    } finally {
      await probe.end();
    }
  });

  it("answers a query cut off by the timeout with 503 query_timeout", async () => {
    const started = Date.now();
    const err = await withStatementTimeout(
      200,
      (tx) => tx.$queryRaw`SELECT pg_sleep(5)::text`
    ).catch((e: unknown) => e);

    expect(Date.now() - started).toBeLessThan(3000);
    const { status, body, headers } = answered(err);
    expect(status).toBe(503);
    expect(body.error).toBe("query_timeout");
    expect(headers["Retry-After"]).toBeDefined();
  });

  it("raises the timeout for its own transaction only", async () => {
    expect(
      await withStatementTimeout(120_000, (tx) => showStatementTimeout(tx))
    ).toBe("2min");
    expect(await showStatementTimeout(prisma)).toBe("30s");
  });
});

describe("prisma.$transaction", () => {
  it("runs before-commit hooks under a spy that calls through", async () => {
    const original = prisma.$transaction.bind(prisma);
    const ran: string[] = [];
    const spy = vi.spyOn(prisma, "$transaction").mockImplementation(((
      ...args: unknown[]
    ) => {
      ran.push("spy");
      return (original as (...a: unknown[]) => unknown)(...args);
    }) as never);
    try {
      await prisma.$transaction(async (tx) => {
        onBeforeCommit(tx, async () => {
          ran.push("hook");
        });
        ran.push("fn");
      });
    } finally {
      spy.mockRestore();
    }

    expect(ran).toEqual(["spy", "fn", "hook"]);
  });

  it("still runs hooks once a spy is restored", async () => {
    vi.spyOn(prisma, "$transaction").mockRestore();
    let ran = false;
    await prisma.$transaction(async (tx) => {
      onBeforeCommit(tx, async () => {
        ran = true;
      });
    });

    expect(ran).toBe(true);
  });
});
