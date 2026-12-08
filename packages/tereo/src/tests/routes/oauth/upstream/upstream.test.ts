// @module-tag int
// @module-tag auth
import { getTestPrincipalToken } from "../../../support/principals.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateUniqueId } from "../../../support/auth/crypto.js";
import { prisma } from "../../../../utils/db/prisma.js";
import { CORE_URL } from "../../../support/coreUrl.js";
import {
  startFakeOidcProvider,
  type FakeOidcProvider,
} from "../../../support/fakeOidcProvider.js";

let adminToken: string;

beforeAll(async () => {
  adminToken = await getTestPrincipalToken({
    permissions: ["tereo.identity-providers.write"],
  });
});

interface Provider {
  id: string;
  slug: string;
  displayName: string;
}

const admin = (method: string, path: string, body?: unknown) =>
  fetch(`${CORE_URL}/v1/admin/identity-providers${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const createProvider = async (
  fake: FakeOidcProvider,
  overrides: Record<string, unknown> = {}
): Promise<Provider> => {
  const res = await admin("POST", "", {
    slug: `up-${generateUniqueId().toLowerCase()}`.slice(0, 40),
    displayName: `Upstream ${generateUniqueId()}`,
    kind: "oidc",
    issuer: fake.issuer,
    clientId: fake.clientId,
    clientSecret: fake.clientSecret,
    ...overrides,
  });
  expect(res.status).toBe(201);
  return (await res.json()) as Provider;
};

const deactivate = async (provider: Provider) => {
  expect((await admin("POST", `/${provider.id}/deactivate`)).status).toBe(200);
};

describe("GET /oauth/upstream/providers", () => {
  let fake: FakeOidcProvider;

  beforeAll(async () => {
    fake = await startFakeOidcProvider();
  });

  afterAll(async () => {
    await fake.close();
  });

  it("lists active providers by display name and hides deactivated ones", async () => {
    const zed = await createProvider(fake, { displayName: "Zed Upstream" });
    const abe = await createProvider(fake, { displayName: "Abe Upstream" });
    const gone = await createProvider(fake);
    await deactivate(gone);

    const list = (await readAll({ limit: "200" })).flat();
    expect(Object.keys(list[0]).sort()).toEqual(["displayName", "slug"]);
    const slugs = list.map((p) => p.slug);
    expect(slugs).not.toContain(gone.slug);
    expect(slugs.indexOf(abe.slug)).toBeLessThan(slugs.indexOf(zed.slug));
    expect(list).toContainEqual({
      slug: abe.slug,
      displayName: "Abe Upstream",
    });
  });

  it("pages forward and back without a token, and counts the active providers", async () => {
    await createProvider(fake);
    await createProvider(fake);
    const active = await prisma.identityProvider.count({
      where: { isActive: true },
    });
    // A few pages whatever other files left in the database: a tiny limit
    // over all of them would run into the rate limiter.
    const limit = String(Math.min(200, Math.ceil(active / 4)));
    const forward = await readAll({ limit });
    expect(forward.length).toBeGreaterThan(1);
    const backward: Summary[][] = [];
    let page = await get({ limit, cursor: lastPrev! });
    expect(page.status).toBe(200);
    backward.unshift(page.body.data);
    while (page.body.prevCursor) {
      page = await get({ limit, cursor: page.body.prevCursor });
      expect(page.status).toBe(200);
      backward.unshift(page.body.data);
    }
    expect([...backward.flat(), ...forward[forward.length - 1]]).toEqual(
      forward.flat()
    );
    expect(forward.flat()).toHaveLength(active);
    const counted = await get({ limit: "1", includeTotal: "true" });
    expect(counted.body.total).toBe(active);
    expect("total" in (await get({ limit: "1" })).body).toBe(false);
  });

  it("defaults to 50 a page and refuses a limit over 200 or a foreign cursor", async () => {
    await createProvider(fake);
    await createProvider(fake);
    expect((await get({})).body.limit).toBe(50);
    expect((await get({ limit: "201" })).status).toBe(400);
    const first = await get({ limit: "1" });
    const resorted = await get({
      limit: "1",
      sortDir: "desc",
      cursor: first.body.nextCursor!,
    });
    expect(resorted.status).toBe(400);
    expect(resorted.body.error).toBe("invalid_cursor");
  });

  it("carries request_id on its errors: it is Tereo's own JSON route, not an RFC endpoint", async () => {
    const res = await fetch(`${CORE_URL}/oauth/upstream/providers?limit=201`);
    const body = (await res.json()) as { error: string; request_id?: string };
    expect(res.status).toBe(400);
    expect(body.error).toBe("invalid_request");
    expect(body.request_id).toBe(res.headers.get("x-request-id"));
  });
});

interface Summary {
  slug: string;
  displayName: string;
}

interface SummaryPage {
  data: Summary[];
  hasMore: boolean;
  limit: number;
  nextCursor: string | null;
  prevCursor: string | null;
  total?: number;
  error?: string;
}

const get = async (query: Record<string, string>) => {
  const res = await fetch(
    `${CORE_URL}/oauth/upstream/providers?${new URLSearchParams(query)}`
  );
  return { status: res.status, body: (await res.json()) as SummaryPage };
};

/** The page before the last page `readAll` read, for reading back. */
let lastPrev: string | null = null;

/** Every page of the list, following nextCursor. */
const readAll = async (query: Record<string, string>) => {
  const pages: Summary[][] = [];
  let cursor: string | null = null;
  do {
    const page = await get({ ...query, ...(cursor ? { cursor } : {}) });
    expect(page.status).toBe(200);
    pages.push(page.body.data);
    lastPrev = page.body.prevCursor;
    cursor = page.body.hasMore ? page.body.nextCursor : null;
  } while (cursor);
  return pages;
};
