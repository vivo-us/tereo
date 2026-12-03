// @module-tag int
// @module-tag auth
import { prisma } from "../../../../../../../../utils/db/prisma.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchJson } from "../../../../../../../support/http.js";
import { randomUUID } from "node:crypto";
import {
  BRANDING_URL,
  brandingPrincipal,
  createBrandingClient,
  deleteBrandingClients,
} from "../../../../../../../support/branding.js";
import {
  getPage,
  readTotals,
  walkPages,
} from "../../../../../../../support/pages.js";

type Principal = Awaited<ReturnType<typeof brandingPrincipal>>;

describe("/v1/admin/branding/clients/:id/grants", () => {
  let owner: Principal;
  let grantee: Principal;
  const clientIds: string[] = [];

  const grantsUrl = (id: string) => `${BRANDING_URL}/clients/${id}/grants`;
  const put = (id: string, token: string) =>
    fetchJson("PUT", `${BRANDING_URL}/clients/${id}`, token, {
      headline: "Hello",
    });

  beforeAll(async () => {
    [owner, grantee] = await Promise.all([
      brandingPrincipal(["tereo.branding.write"]),
      brandingPrincipal(["tereo.branding.write"]),
    ]);
  });

  afterAll(async () => {
    await deleteBrandingClients(clientIds);
  });

  const newClient = async () => {
    const client = await createBrandingClient(owner.userId);
    clientIds.push(client.id);
    return client;
  };

  it("grants, lists, lets the grantee edit, and revokes", async () => {
    const client = await newClient();
    expect((await put(client.id, grantee.token)).status).toBe(403);

    const added = await fetchJson("POST", grantsUrl(client.id), owner.token, {
      userId: grantee.userId,
    });
    expect(added.status).toBe(201);
    expect((await put(client.id, grantee.token)).status).toBe(200);

    const list = await fetchJson("GET", grantsUrl(client.id), owner.token);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({
      userId: grantee.userId,
      grantedBy: owner.userId,
    });
    expect(list.body.data[0]).toHaveProperty("email");
    expect(list.body.data[0]).toHaveProperty("name");
    expect(typeof list.body.data[0].grantedAt).toBe("string");

    const revoked = await fetchJson(
      "DELETE",
      `${grantsUrl(client.id)}/${grantee.userId}`,
      owner.token
    );
    expect(revoked.status).toBe(204);
    expect((await put(client.id, grantee.token)).status).toBe(403);
    expect(
      (await fetchJson("GET", grantsUrl(client.id), owner.token)).body.data
    ).toEqual([]);
  });

  it("pages the grants oldest first or by email, both ways, and counts them", async () => {
    const client = await newClient();
    const grantees = [];
    for (let i = 0; i < 5; i++) {
      const p = await brandingPrincipal(["tereo.branding.write"]);
      const res = await fetchJson("POST", grantsUrl(client.id), owner.token, {
        userId: p.userId,
      });
      expect(res.status).toBe(201);
      grantees.push(p.userId);
    }
    const path = `/v1/admin/branding/clients/${client.id}/grants`;

    const { pages, forward, backward } = await walkPages(path, owner.token, {
      limit: "2",
    });
    expect(pages.map((p) => p.body.data.length)).toEqual([2, 2, 1]);
    expect(pages[0].body).toMatchObject({ limit: 2, prevCursor: null });
    expect(backward).toEqual(forward);
    const byGrantee = pages.flatMap((p) =>
      p.body.data.map((g) => (g as unknown as { userId: string }).userId)
    );
    expect(byGrantee).toEqual(grantees);

    const byEmail = await walkPages(path, owner.token, {
      limit: "2",
      sort: "email",
    });
    const emails = byEmail.pages.flatMap((p) =>
      p.body.data.map((g) => (g as unknown as { email: string }).email)
    );
    expect(emails).toEqual([...emails].sort());
    expect(await readTotals(path, owner.token, { limit: "2" })).toEqual({
      total: 5,
      nextTotal: 5,
      omittedWithoutFlag: true,
    });

    const cursor = pages[0].body.nextCursor!;
    const other = await newClient();
    for (const [p, query] of [
      [`/v1/admin/branding/clients/${other.id}/grants`, { limit: "2", cursor }],
      [path, { limit: "2", cursor, sort: "email" }],
    ] as const) {
      const res = await getPage(p, owner.token, query);
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("invalid_cursor");
    }
    expect((await getPage(path, owner.token)).body.limit).toBe(50);
    expect((await getPage(path, owner.token, { limit: "201" })).status).toBe(
      400
    );
  });

  it("can grant again after a revoke", async () => {
    const client = await newClient();
    const body = { userId: grantee.userId };
    const url = grantsUrl(client.id);
    expect((await fetchJson("POST", url, owner.token, body)).status).toBe(201);
    await fetchJson("DELETE", `${url}/${grantee.userId}`, owner.token);
    expect((await fetchJson("POST", url, owner.token, body)).status).toBe(201);
  });

  it("answers 409 for a duplicate active grant", async () => {
    const client = await newClient();
    const body = { userId: grantee.userId };
    const url = grantsUrl(client.id);
    await fetchJson("POST", url, owner.token, body);
    const res = await fetchJson("POST", url, owner.token, body);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("conflict");
  });

  it("answers 404 for an unknown user", async () => {
    const client = await newClient();
    const res = await fetchJson("POST", grantsUrl(client.id), owner.token, {
      userId: randomUUID(),
    });
    expect(res.status).toBe(404);
  });

  it("answers 404 for an unknown client", async () => {
    const res = await fetchJson("GET", grantsUrl(randomUUID()), owner.token);
    expect(res.status).toBe(404);
  });

  it("answers 400 for a malformed body", async () => {
    const client = await newClient();
    const res = await fetchJson("POST", grantsUrl(client.id), owner.token, {
      userId: "nope",
    });
    expect(res.status).toBe(400);
  });

  it("answers 400 user_inactive for a deactivated user", async () => {
    const client = await newClient();
    const inactive = await brandingPrincipal(["tereo.branding.write"]);
    await prisma.user.update({
      where: { id: inactive.userId },
      data: { isActive: false },
    });
    const res = await fetchJson("POST", grantsUrl(client.id), owner.token, {
      userId: inactive.userId,
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("user_inactive");
  });
});
