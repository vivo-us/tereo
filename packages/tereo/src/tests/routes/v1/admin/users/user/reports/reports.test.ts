// @module-tag int
// @module-tag auth
import { getTestPrincipalToken } from "../../../../../../support/principals.js";
import { createTestUser } from "../../../../../../support/auth/users.js";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "../../../../../../../utils/db/prisma.js";
import { adminApi } from "../../../../../../support/groups.js";
import {
  HTTP_STATUS,
  NON_EXISTENT_UUID,
} from "../../../../../../support/auth/constants.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../support/pages.js";

const userIds: string[] = [];
let reader: string;

const user = async (opts: { isActive?: boolean } = {}) => {
  const created = await createTestUser(opts);
  userIds.push(created.id);
  return created.id;
};
const link = (id: string, reportsToId: string) =>
  prisma.user.update({ where: { id }, data: { reportsToId } });

const reports = (id: string, query = "", token = reader) =>
  adminApi("GET", `/users/${id}/reports${query}`, token);

/** D <- C <- {B (inactive), E}, and A <- B. */
const tree = async () => {
  const [d, c, b, e, a] = [
    await user(),
    await user(),
    await user({ isActive: false }),
    await user(),
    await user(),
  ];
  await link(c, d);
  await link(b, c);
  await link(e, c);
  await link(a, b);
  return { d, c, b, e, a };
};

beforeAll(async () => {
  reader = await getTestPrincipalToken({ permissions: ["tereo.users.read"] });
});

afterAll(async () => {
  await prisma.user.updateMany({
    where: { id: { in: userIds } },
    data: { reportsToId: null },
  });
});

describe("GET /v1/admin/users/:id/reports", () => {
  it("lists direct reports", async () => {
    const { d, c } = await tree();
    const res = await reports(d);
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body.nextCursor).toBeNull();
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: c,
      reportsToId: d,
      depth: 1,
      isActive: true,
    });
    expect(Object.keys(res.body.data[0]).sort()).toEqual([
      "depth",
      "email",
      "id",
      "isActive",
      "name",
      "reportsToId",
      "userType",
    ]);
  });

  it("lists everyone below, through deactivated users", async () => {
    const { d, c, b, e, a } = await tree();
    const res = await reports(d, "?transitive=true");
    expect(res.status).toBe(HTTP_STATUS.OK);
    const byId = new Map(
      (res.body.data as { id: string; depth: number; isActive: boolean }[]).map(
        (r) => [r.id, r]
      )
    );
    expect([...byId.keys()].sort()).toEqual([c, b, e, a].sort());
    expect(byId.get(a)?.depth).toBe(3);
    expect(byId.get(b)?.isActive).toBe(false);
  });

  it("a user with no reports gets an empty list", async () => {
    const lone = await user();
    const res = await reports(lone, "?transitive=true");
    expect(res.status).toBe(HTTP_STATUS.OK);
    expect(res.body).toEqual({
      data: [],
      hasMore: false,
      limit: 50,
      nextCursor: null,
      prevCursor: null,
    });
  });

  it("pages everyone below by email or by depth, the filter bound to the cursor", async () => {
    const { d, c, b, e, a } = await tree();
    const path = `/v1/admin/users/${d}/reports`;
    const emails = new Map(
      (
        await prisma.user.findMany({
          where: { id: { in: [c, b, e, a] } },
          select: { id: true, email: true },
        })
      ).map((u) => [u.id, u.email])
    );
    const byEmail = [c, b, e, a].sort((x, y) =>
      emails.get(x)! < emails.get(y)! ? -1 : 1
    );

    const email = await walkPages(path, reader, {
      transitive: "true",
      limit: "3",
    });
    expect(email.pages.map((p) => p.body.data.length)).toEqual([3, 1]);
    expect(email.forward).toEqual(byEmail);
    expect(email.backward).toEqual(byEmail);

    const depth = await walkPages(path, reader, {
      transitive: "true",
      sort: "depth",
      sortDir: "desc",
      limit: "1",
    });
    expect(depth.forward[0]).toBe(a);
    expect(depth.forward[3]).toBe(c);
    expect(depth.backward).toEqual(depth.forward);

    const direct = await getPage(path, reader, {
      limit: "3",
      cursor: email.pages[0].body.nextCursor!,
    });
    expect(direct.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(direct.body.error).toBe("invalid_cursor");
  });

  it("counts everyone below, or only direct reports, with includeTotal", async () => {
    const { d } = await tree();
    const path = `/v1/admin/users/${d}/reports`;
    expect(
      await readTotals(path, reader, { transitive: "true", limit: "3" })
    ).toEqual({ total: 4, nextTotal: 4, omittedWithoutFlag: true });
    expect(await readTotals(path, reader)).toEqual({
      total: 1,
      nextTotal: 1,
      omittedWithoutFlag: true,
    });
  });

  it("refuses a limit over 200", async () => {
    const res = await reports(await user(), "?limit=201");
    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
  });

  it("unknown user is 404", async () => {
    const res = await reports(NON_EXISTENT_UUID);
    expect(res.status).toBe(HTTP_STATUS.NOT_FOUND);
  });

  it("transitive=maybe is 400 invalid_request", async () => {
    const res = await reports(await user(), "?transitive=maybe");
    expect(res.status).toBe(HTTP_STATUS.BAD_REQUEST);
    expect(res.body.error).toBe("invalid_request");
  });

  it("a token carrying only tereo.groups.read is 403", async () => {
    const token = await getTestPrincipalToken({
      permissions: ["tereo.groups.read"],
    });
    const res = await reports(await user(), "", token);
    expect(res.status).toBe(HTTP_STATUS.FORBIDDEN);
  });
});
