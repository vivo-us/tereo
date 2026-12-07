// @module-tag unit
// @module-tag provisioning
import { validateSet } from "../../../utils/provisioning/validate.js";
import { describe, expect, it } from "vitest";
import type {
  LoadedDocument,
  ResolvedService,
} from "../../../utils/provisioning/load.js";

// A custom role may grant only permissions core or a service in the set
// declares; core's pre-0.9 names are declared by no one.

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

describe("permissions in custom roles", () => {
  it("refuses an old core permission as declared by no service", () => {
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
      'roles.json: roles[support]: permission "file-service.objects.read" is declared by no service in the set nor by core',
    ]);
  });

  it("refuses the old superuser the same way", () => {
    expect(
      validate(doc("roles.json", { roles: [role("root", ["admin"])] }))
    ).toEqual([
      'roles.json: roles[root]: permission "admin" is declared by no service in the set nor by core',
    ]);
  });

  it("reports every undeclared name across documents in one run", () => {
    expect(
      validate(
        doc("a.json", { roles: [role("one", ["webhooks.emit"])] }),
        doc("b.json", { roles: [role("two", ["services.approve"])] })
      )
    ).toEqual([
      'a.json: roles[one]: permission "webhooks.emit" is declared by no service in the set nor by core',
      'b.json: roles[two]: permission "services.approve" is declared by no service in the set nor by core',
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

  it("refuses a released prefix nobody declares", () => {
    expect(
      validate(
        doc("roles.json", { roles: [role("auditor", ["audit-logs.read"])] })
      )
    ).toEqual([
      'roles.json: roles[auditor]: permission "audit-logs.read" is declared by no service in the set nor by core',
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
    expect(
      validate(
        doc("files.json", {
          service: {
            ...service("files-service", "file-service", [
              "file-service.items.read",
            ]),
            eventTypes: [
              {
                eventType: "file-service.thing.happened",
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
