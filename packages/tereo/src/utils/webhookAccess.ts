import { SYSTEM_USER_ID, TEST_EVENT_TYPE } from "../definitions/index.js";
import { PERMISSIONS } from "../definitions/permissions.js";
import type { WebhookScope } from "./webhookOwnership.js";
import { canReadBucket } from "./bucketAccess.js";
import { hasPermission } from "./permissions.js";
import { capToCeiling } from "./coreAccess.js";
import db from "./db/index.js";
import {
  ForbiddenError,
  ManagedByIntegrationError,
  ManagedByProvisioningError,
  NotFoundError,
} from "./errors.js";

/**
 * A webhook endpoint acts as the user who created it: it is sent an event only
 * while that user is active and could read the event themselves — through
 * `tereo.webhooks.read` and the event type's `readPermission` in the event's
 * organization, and for a file event, read access to the bucket it names. An
 * endpoint a service owns acts as the service's account, which needs no
 * `tereo.webhooks.read`: its subscriptions come from provisioning, not the API.
 * An organization's admins and owners read its groups' events without the
 * event type's `readPermission`, as they manage those groups.
 */

/** File events carry their bucket in `data.bucketName`. */
const BUCKET_EVENT_PREFIX = "tereo.files.";

/**
 * Group events, which an organization's admins and owners read for its own
 * groups. A global group's event names no organization in its data.
 */
const GROUP_EVENT_PREFIX = "tereo.auth.group.";

/** Device events, which their own service reads without a permission. */
const DEVICE_EVENT_PREFIX = "tereo.auth.device.";

const isGroupEvent = (eventType: string) =>
  eventType.startsWith(GROUP_EVENT_PREFIX);
const isTestEvent = (eventType: string) => eventType === TEST_EVENT_TYPE;
const isDeviceEvent = (eventType: string) =>
  eventType.startsWith(DEVICE_EVENT_PREFIX);

/**
 * Whether the caller is the account of a service that declares devices: it
 * reads its own devices' events without `tereo.devices.read`, as delivery
 * sends them (`createRecipientCheck`).
 */
const enrolsDevices = async (caller: {
  oauthClientId?: string | null;
}): Promise<boolean> => {
  if (!caller.oauthClientId) return false;
  const service = await db.services.getByClientId(caller.oauthClientId);
  return !!service && service.devicePolicy !== null;
};

export interface EventReadRule {
  eventType: string;
  readPermission: string | null;
}

interface Reader {
  userId: string;
  permissions: string[];
  /** The caller's own client, when it is a service's account. */
  oauthClientId?: string | null;
  /** A delegated token's ceiling, which caps the org-admin tier too. */
  ceiling?: string[];
}

/**
 * Whether `reader` acts as an admin or owner of `organizationId`, as
 * `requireOrgRole("admin")` would let them: through `tereo.organizations.write`, or
 * an admin or owner membership while the organization is active.
 */
const actsAsOrgAdmin = async (
  reader: Reader,
  organizationId: string
): Promise<boolean> => {
  if (
    reader.ceiling &&
    !hasPermission(reader.ceiling, "tereo.organizations.write")
  ) {
    return false;
  }
  if (hasPermission(reader.permissions, "tereo.organizations.write")) {
    return true;
  }
  return db.organizations.isActiveMember(reader.userId, organizationId, [
    "admin",
    "owner",
  ]);
};

/** Whether `event` is a group event of the organization it is emitted in. */
const isOwnOrgGroupEvent = (
  event: FanoutEvent
): event is FanoutEvent & {
  organizationId: string;
} =>
  isGroupEvent(event.eventType) &&
  event.organizationId !== null &&
  event.data.organizationId === event.organizationId;

/**
 * 403 unless the caller (`permissions` are theirs in the endpoint's
 * organization, `organizationId`) reads every event type in `rules`. A file
 * event's bucket is checked per event, when it is sent; so is a group event's
 * organization, for a caller who reads them as an org admin, and a device
 * event's service, for the account of a service that enrols devices.
 */
export const assertMaySubscribe = async (
  caller: Reader,
  organizationId: string | null,
  rules: EventReadRule[]
): Promise<void> => {
  const lacking = rules.filter(
    (r) =>
      r.readPermission && !hasPermission(caller.permissions, r.readPermission)
  );
  const orgAdmin =
    organizationId !== null &&
    lacking.some((r) => isGroupEvent(r.eventType)) &&
    (await actsAsOrgAdmin(caller, organizationId));
  const ownDevices =
    lacking.some((r) => isDeviceEvent(r.eventType)) &&
    (await enrolsDevices(caller));
  const unreadable = lacking.filter(
    (r) =>
      !(orgAdmin && isGroupEvent(r.eventType)) &&
      !(ownDevices && isDeviceEvent(r.eventType))
  );
  if (unreadable.length > 0) {
    throw new ForbiddenError(
      `Insufficient permissions to receive: ${unreadable
        .map((r) => `${r.eventType} (needs ${r.readPermission})`)
        .join(", ")}`
    );
  }
};

/**
 * The permissions a user acts with in `organizationId`: their global roles,
 * and that organization's roles while they are a member of it and it is
 * active. Outside any organization, only their global roles. Null for an
 * inactive user, who acts with none.
 */
const actingPermissions = async (
  userId: string,
  organizationId: string | null
): Promise<string[] | null> => {
  if (!(await db.users.isActive(userId))) return null;
  if (!organizationId) return db.roles.getUserPermissions(userId, null);
  const member = await db.organizations.isActiveMember(userId, organizationId);
  return db.roles.getUserPermissions(userId, member ? organizationId : null);
};

export interface FanoutEvent {
  organizationId: string | null;
  eventType: string;
  data: Record<string, unknown>;
}

/**
 * Whether `actor`, acting in the event's organization, could read it.
 * `orgAdmin` answers `actsAsOrgAdmin` for the actor, memoized by the caller.
 */
const mayReadEvent = async (
  actor: Reader,
  event: FanoutEvent,
  readPermission: string | null,
  {
    requireWebhooksRead = true,
    orgAdmin = (organizationId) => actsAsOrgAdmin(actor, organizationId),
  }: {
    requireWebhooksRead?: boolean;
    orgAdmin?: (organizationId: string) => Promise<boolean>;
  } = {}
): Promise<boolean> => {
  const { permissions } = actor;
  if (
    requireWebhooksRead &&
    !hasPermission(permissions, PERMISSIONS.WEBHOOKS.READ)
  )
    return false;
  if (
    readPermission &&
    !hasPermission(permissions, readPermission) &&
    !(isOwnOrgGroupEvent(event) && (await orgAdmin(event.organizationId)))
  ) {
    return false;
  }
  if (!isFileEvent(event.eventType)) return true;
  const { bucketName } = event.data;
  // A file event that names no bucket is read only by whoever reads them all.
  if (typeof bucketName !== "string") {
    return hasPermission(permissions, "tereo.files.admin");
  }
  return canReadBucket(
    {
      userId: actor.userId,
      permissions,
      organizationId: event.organizationId,
    },
    bucketName
  );
};

export interface RecipientEndpoint {
  createdBy: string;
  ownerServiceId: string | null;
}

/**
 * Whether `endpoint` may be sent `event`. Build one per event: each creator's
 * answer is computed once however many endpoints they made.
 */
export const createRecipientCheck = (
  event: FanoutEvent,
  readPermission: string | null
): ((endpoint: RecipientEndpoint) => Promise<boolean>) => {
  const answers = new Map<string, Promise<boolean>>();

  const decide = async (userId: string, owned: boolean): Promise<boolean> => {
    if (userId === SYSTEM_USER_ID) return true;
    const permissions = await actingPermissions(userId, event.organizationId);
    if (!permissions) return false;
    return mayReadEvent({ userId, permissions }, event, readPermission, {
      requireWebhooksRead: !owned,
    });
  };

  // A device's events go to its own service's endpoints without
  // `tereo.devices.read`: the service enrolled it. Its endpoints are those it
  // owns and those its account made through the API.
  const deviceServiceId =
    isDeviceEvent(event.eventType) && typeof event.data.serviceId === "string"
      ? event.data.serviceId
      : null;
  let serviceAccount: Promise<string | null> | undefined;
  const serviceAccountId = () =>
    (serviceAccount ??= db.services
      .getServiceAccountUser(deviceServiceId!)
      .then((s) => s.client?.serviceAccountUser?.id ?? null));

  return async ({ createdBy, ownerServiceId }) => {
    const owned = ownerServiceId !== null;
    if (
      deviceServiceId !== null &&
      (ownerServiceId === deviceServiceId ||
        createdBy === (await serviceAccountId()))
    ) {
      return db.users.isActive(createdBy);
    }
    const key = `${createdBy}:${owned}`;
    let answer = answers.get(key);
    if (!answer) {
      answer = decide(createdBy, owned);
      answers.set(key, answer);
    }
    return answer;
  };
};

/**
 * Whether `endpoint` may still be sent a stored delivery, decided as when
 * its event was fanned out: its creator may have lost the access that let
 * the event through since. A test send's payload is core's own.
 */
export const mayResendDelivery = async (
  endpoint: RecipientEndpoint & { organizationId: string | null },
  delivery: { eventType: string; payload: unknown }
): Promise<boolean> => {
  if (isTestEvent(delivery.eventType)) return true;
  const payload = delivery.payload as {
    organizationId?: unknown;
    data?: unknown;
  } | null;
  const readPermission =
    (await db.eventTypes.readPermissions([delivery.eventType])).get(
      delivery.eventType
    ) ?? null;
  return createRecipientCheck(
    {
      // As the delivery view reads one that names none: the endpoint's.
      organizationId:
        typeof payload?.organizationId === "string" ||
        payload?.organizationId === null
          ? payload.organizationId
          : endpoint.organizationId,
      eventType: delivery.eventType,
      data:
        payload?.data && typeof payload.data === "object"
          ? (payload.data as Record<string, unknown>)
          : {},
    },
    readPermission
  )(endpoint);
};

/**
 * The endpoint, if the caller may see it in `scope`: for an integration, one
 * it owns; otherwise the scope organization's own, or, with `tereo.webhooks.admin`,
 * an owned endpoint sent every organization's events. An endpoint an
 * integration owns is seen by anyone else only with `tereo.webhooks.admin`: it is
 * sent what the integration may read, so whoever could redirect it could read
 * that too. Any other is a 404, as if it did not exist.
 */
export const getVisibleEndpoint = async (
  id: string,
  viewer: { permissions: string[] },
  { organizationId, owner }: WebhookScope
) => {
  const endpoint = await db.webhookEndpoints.getById(id);
  const isAdmin = hasPermission(viewer.permissions, PERMISSIONS.WEBHOOKS.ADMIN);
  const visible = owner
    ? endpoint.ownerServiceId === owner.id
    : endpoint.ownerService?.kind === "integration" && !isAdmin
      ? false
      : endpoint.organizationId === null
        ? isAdmin
        : endpoint.organizationId === organizationId;
  if (!visible) throw new NotFoundError("Webhook endpoint not found");
  return endpoint;
};

/**
 * 409 `managed_by_integration` unless the caller is the integration that owns
 * `endpoint`, if one does. Anyone else (an admin, see `getVisibleEndpoint`)
 * may only pause, archive, restore or delete it.
 */
export const assertNotManagedByIntegration = (
  endpoint: {
    ownerServiceId: string | null;
    ownerService: { kind: string } | null;
  },
  { owner }: WebhookScope
): void => {
  if (endpoint.ownerService?.kind !== "integration") return;
  if (owner?.id === endpoint.ownerServiceId) return;
  throw new ManagedByIntegrationError();
};

export const isFileEvent = (eventType: string) =>
  eventType.startsWith(BUCKET_EVENT_PREFIX);

/**
 * Whether `caller` may choose where `endpoint`'s file events go. They are
 * sent by its creator's bucket access, which no one else's permissions are
 * checked against: only the creator or `tereo.webhooks.admin` may.
 */
const mayDirectFileEvents = (
  caller: { userId: string; permissions: string[] },
  endpoint: { createdBy: string }
): boolean =>
  endpoint.createdBy === caller.userId ||
  hasPermission(caller.permissions, PERMISSIONS.WEBHOOKS.ADMIN);

/**
 * 403 unless the caller may direct the endpoint's file events, for a change
 * that would send them somewhere its creator did not choose: a new URL or
 * custom headers while it is (or will be) subscribed to a `tereo.files.*`
 * event type, or a `tereo.files.*` event type it is not yet subscribed to.
 */
export const assertMayRedirectFileEvents = (
  caller: { userId: string; permissions: string[] },
  endpoint: { createdBy: string; eventTypes: string[] },
  change: { redirects: boolean; eventTypes?: string[] }
): void => {
  if (mayDirectFileEvents(caller, endpoint)) return;
  const before = endpoint.eventTypes.filter(isFileEvent);
  const after = (change.eventTypes ?? endpoint.eventTypes).filter(isFileEvent);
  const redirected =
    change.redirects && (before.length > 0 || after.length > 0);
  const added = after.some((eventType) => !before.includes(eventType));
  if (redirected || added) {
    throw new ForbiddenError(
      "Only the endpoint's creator or tereo.webhooks.admin may change where its file events go: its URL, custom headers or file event types"
    );
  }
};

/**
 * Whether `caller` may resend `endpoint`'s file-service deliveries, which its
 * creator's bucket access let through. A provisioned endpoint's URL comes
 * from its document; any other's may have been changed since the delivery.
 */
export const mayResendFileEvents = (
  caller: { userId: string; permissions: string[] },
  endpoint: { createdBy: string; provisioned: boolean }
): boolean => endpoint.provisioned || mayDirectFileEvents(caller, endpoint);

/** 409 `managed_by_provisioning`: a provisioned endpoint changes only through its file. */

export const assertNotProvisioned = (endpoint: {
  provisioned: boolean;
}): void => {
  if (endpoint.provisioned) throw new ManagedByProvisioningError();
};

interface StoredDelivery {
  eventType: string;
  payload: unknown;
  responseBody: string | null;
}

/**
 * `deliveries` as `viewer` may see them: the payload, and the receiver's
 * response that may echo it, only when the viewer could read the event
 * (`viewer.permissions` are those of their request, in the scope's
 * organization). An all-organization endpoint carries other organizations'
 * events: each is judged by what the viewer may read in the event's own
 * organization. An integration reading its own needs no `tereo.webhooks.read`, as
 * when they are sent.
 */
export const redactUnreadable = async <T extends StoredDelivery>(
  viewer: Reader,
  { organizationId, owner }: WebhookScope,
  deliveries: T[]
): Promise<(T & { payloadRedacted: boolean })[]> => {
  const readPermissions = await db.eventTypes.readPermissions(
    deliveries.map((d) => d.eventType)
  );
  const permissionsIn = new Map<string | null, Promise<string[]>>();
  if (organizationId) {
    permissionsIn.set(organizationId, Promise.resolve(viewer.permissions));
  }
  // Another organization's are read live, so capped here as the request's are.
  const permissionsOf = (org: string | null) => {
    let permissions = permissionsIn.get(org);
    if (!permissions) {
      permissions = actingPermissions(viewer.userId, org).then((p) =>
        capToCeiling(p ?? [], viewer.ceiling)
      );
      permissionsIn.set(org, permissions);
    }
    return permissions;
  };
  const adminIn = new Map<string, Promise<boolean>>();
  const orgAdmin = (org: string) => {
    let answer = adminIn.get(org);
    if (!answer) {
      answer = permissionsOf(org).then((permissions) =>
        actsAsOrgAdmin(
          { userId: viewer.userId, permissions, ceiling: viewer.ceiling },
          org
        )
      );
      adminIn.set(org, answer);
    }
    return answer;
  };
  return Promise.all(
    deliveries.map(async (delivery) => {
      const payload = delivery.payload as {
        data?: unknown;
        organizationId?: unknown;
      } | null;
      const data =
        payload?.data && typeof payload.data === "object"
          ? (payload.data as Record<string, unknown>)
          : {};
      // An event of no organization (an app service's bucket) is read with
      // global permissions. A test send names no organization; it is the
      // request's, and a platform integration's has none: core's own test
      // payload, read with the integration's global permissions.
      const outsideOrganizations =
        payload?.organizationId === null && !isTestEvent(delivery.eventType);
      const eventOrg =
        typeof payload?.organizationId === "string"
          ? payload.organizationId
          : organizationId;
      const readPermission = readPermissions.get(delivery.eventType) ?? null;
      const readable = outsideOrganizations
        ? await mayReadEvent(
            {
              userId: viewer.userId,
              permissions: await permissionsOf(null),
              ceiling: viewer.ceiling,
            },
            { organizationId: null, eventType: delivery.eventType, data },
            readPermission,
            { requireWebhooksRead: !owner }
          )
        : eventOrg === null
          ? !readPermission || hasPermission(viewer.permissions, readPermission)
          : await mayReadEvent(
              {
                userId: viewer.userId,
                permissions: await permissionsOf(eventOrg),
                ceiling: viewer.ceiling,
              },
              { organizationId: eventOrg, eventType: delivery.eventType, data },
              readPermission,
              { requireWebhooksRead: !owner, orgAdmin }
            );
      return readable
        ? { ...delivery, payloadRedacted: false }
        : {
            ...delivery,
            payload: null,
            responseBody: null,
            payloadRedacted: true,
          };
    })
  );
};
