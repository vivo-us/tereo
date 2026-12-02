// @module-tag int
// @module-tag provisioning
import { declarationFor, provisionService } from "../support/provisioning.js";
import { CORE_SERVICE_ID } from "../../definitions/coreService.js";
import { registerCore } from "../../utils/coreRegistration.js";
import { prisma } from "../../utils/db/prisma.js";
import { describe, it, expect } from "vitest";

// Core's event types and buckets moved under `tereo`, so the prefixes they
// used are free for app services; only `tereo` and `admin` stay reserved.

describe("namespaces core used to reserve", () => {
  it.each(["file-service", "auth"])(
    "lets a service take %s, and core still registers",
    async (namespace) => {
      await provisionService({
        slug: `freed-${namespace}`,
        namespace,
        declaration: declarationFor(namespace, {
          buckets: [
            {
              bucketName: `${namespace}-uploads`,
              description: "Uploads",
              policy: "private",
            },
          ],
        }),
      });

      const owned = await prisma.eventType.findUniqueOrThrow({
        where: { eventType: `${namespace}.item.created` },
        include: { service: { select: { namespace: true } } },
      });
      expect(owned.service.namespace).toBe(namespace);
      expect(
        await prisma.bucket.count({
          where: { name: `${namespace}-uploads`, deletedAt: null },
        })
      ).toBe(1);

      await registerCore();
      const core = await prisma.eventType.findUniqueOrThrow({
        where: { eventType: "tereo.files.object.created" },
      });
      expect(core.serviceId).toBe(CORE_SERVICE_ID);
      expect(core.retiredAt).toBeNull();
    }
  );

  it.each(["tereo", "tereo-x", "admin"])(
    "still refuses the namespace %s",
    async (namespace) => {
      await expect(
        provisionService({
          slug: `reserved-${namespace}`,
          namespace,
          declaration: declarationFor(namespace),
        })
      ).rejects.toThrow(/overlaps/);
    }
  );
});
