// @module-tag unit
// @module-tag provisioning
import { RENAMED_IN } from "../../../definitions/renamedPermissions.js";
import { describe, expect, it } from "vitest";
import {
  renamedPermissionWarnings,
  validateSet,
} from "../../../utils/provisioning/validate.js";
import type {
  LoadedDocument,
  ResolvedService,
} from "../../../utils/provisioning/load.js";

// Core's permissions were renamed to `tereo.<area>.<level>`: a document still
// granting an old name is told the new one, unless a service in the set
// declares that name itself.

const service = (
  slug: string,
  namespace: string,
  permissions: string[]
): ResolvedService => ({
  slug,
  name: slug,
  namespace,
  clientId: slug,
  internalHost: null,
  secretEnv: `${slug.toUpperCase().replace(/-/g, "_")}_SECRET`,
  secretHash: "hash",
  access: { roles: [], audiences: [] },
  permissions: permissions.map((name) => ({
    name,
    displayName: name,
    description: "",
    orgAssignable: false,
  })),
  systemRoles: [],
  buckets: [],
  eventTypes: [],
  webhooks: [],
});

const doc = (
  file: string,
  body: { service?: ResolvedService; roles?: LoadedDocument["roles"] }
): LoadedDocument => ({
  file,
  version: "1.0.0",
  service: body.service ?? null,
  clients: [],
  roles: body.roles ?? [],
});

const role = (name: string, permissions: string[]) => ({
  name,
  displayName: name,
  orgAssignable: false,
  requires2fa: false,
  guestAssignable: false,
  permissions,
});

const validate = (...documents: LoadedDocument[]) => validateSet({ documents });

describe("renamed core permissions in custom roles", () => {
  it("names the replacement of an old core permission", () => {
    expect(
      validate(
        doc("roles.json", {
          roles: [
            role("support", [
              "tereo.files.objects.write",
              "file-service.objects.read",
            ]),
          ],
        })
      )
    ).toEqual([
      `roles.json: roles[support]: permission "file-service.objects.read" was renamed to "tereo.files.objects.read" in tereo ${RENAMED_IN}`,
    ]);
  });

  it("names the replacement of the old superuser", () => {
    expect(
      validate(doc("roles.json", { roles: [role("root", ["admin"])] }))
    ).toEqual([
      `roles.json: roles[root]: permission "admin" was renamed to "tereo.admin" in tereo ${RENAMED_IN}`,
    ]);
  });

  it("reports every old name across documents in one run", () => {
    expect(
      validate(
        doc("a.json", { roles: [role("one", ["webhooks.emit"])] }),
        doc("b.json", { roles: [role("two", ["services.approve"])] })
      )
    ).toEqual([
      `a.json: roles[one]: permission "webhooks.emit" was renamed to "tereo.webhooks.events.write" in tereo ${RENAMED_IN}`,
      `b.json: roles[two]: permission "services.approve" was renamed to "tereo.services.access.write" in tereo ${RENAMED_IN}`,
    ]);
  });

  it("accepts the new names", () => {
    expect(
      validate(
        doc("roles.json", {
          roles: [role("support", ["tereo.files.objects.read", "tereo.admin"])],
        })
      )
    ).toEqual([]);
  });

  it("treats a released prefix nobody declares as the old core name", () => {
    expect(
      validate(
        doc("roles.json", { roles: [role("auditor", ["audit-logs.read"])] })
      )
    ).toEqual([
      `roles.json: roles[auditor]: permission "audit-logs.read" was renamed to "tereo.audit.read" in tereo ${RENAMED_IN}`,
    ]);
  });

  it("lets a service take a released prefix and grant its own permission by that name", () => {
    expect(
      validate(
        doc("audit.json", {
          service: service("audit-logs-service", "audit-logs", [
            "audit-logs.read",
          ]),
        }),
        doc("roles.json", { roles: [role("auditor", ["audit-logs.read"])] })
      )
    ).toEqual([]);
  });

  it("frees core's old prefixes and still refuses tereo and admin", () => {
    // Even one of core's exact old event type and bucket names is the
    // service's own once it declares it.
    expect(
      validate(
        doc("files.json", {
          service: {
            ...service("files-service", "file-service", [
              "file-service.items.read",
            ]),
            eventTypes: [
              {
                eventType: "file-service.object.created",
                description: "",
                readPermission: "file-service.items.read",
              },
            ],
            buckets: [
              {
                bucketName: "file-service-uploads",
                description: "",
                policy: "private",
              },
            ],
          },
        })
      )
    ).toEqual([]);
    for (const namespace of ["tereo", "tereo-x", "admin"]) {
      expect(
        validate(
          doc("t.json", {
            service: service("t-service", namespace, [
              `${namespace}.items.read`,
            ]),
          })
        )
      ).toEqual([expect.stringContaining(`overlaps core's`)]);
    }
  });
});

describe("renamedPermissionWarnings", () => {
  const auditService = doc("audit.json", {
    service: service("audit-logs-service", "audit-logs", ["audit-logs.read"]),
  });

  it("warns when a role grants an old core name a service now declares", () => {
    expect(
      renamedPermissionWarnings({
        documents: [
          auditService,
          doc("roles.json", { roles: [role("auditor", ["audit-logs.read"])] }),
        ],
      })
    ).toEqual([
      `roles.json: roles[auditor]: permission "audit-logs.read" is audit-logs-service's; core's permission of that name was renamed to "tereo.audit.read" in tereo ${RENAMED_IN}`,
    ]);
  });

  it("says nothing of a service's own names that core never used", () => {
    expect(
      renamedPermissionWarnings({
        documents: [
          doc("zz.json", {
            service: service("zz-service", "zz", ["zz.items.read"]),
          }),
          doc("roles.json", { roles: [role("reader", ["zz.items.read"])] }),
        ],
      })
    ).toEqual([]);
  });

  it("says nothing of an old name no service declares, which validation refuses", () => {
    expect(
      renamedPermissionWarnings({
        documents: [
          doc("roles.json", { roles: [role("auditor", ["audit-logs.read"])] }),
        ],
      })
    ).toEqual([]);
  });
});
