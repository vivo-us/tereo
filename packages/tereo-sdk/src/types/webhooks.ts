export interface WebhookServiceClientConfig {
  /**
   * The event types this service declares. Optional: given, `emit` rejects
   * any other before calling core; core enforces ownership either way.
   */
  eventTypes?: string[];
}

export interface EmitEventParams {
  organizationId: string;
  eventType: string;
  entityType: string;
  /** At most 500 characters. */
  entityId: string;
  /** At most 256 KiB as JSON. */
  data: Record<string, unknown>;
  /** Optional idempotency key to prevent duplicate processing (24h TTL on service). */
  idempotencyKey?: string;
  /**
   * Slugs of services or integrations (at most 50): the event goes only to
   * webhook endpoints they own, each still subject to its owner's read
   * permission. Core refuses an unknown slug.
   */
  recipients?: string[];
}

export interface EmitEventResult {
  deliveriesCreated: number;
}

export interface EmitBatchResult {
  results: (EmitEventResult & { eventType: string; entityId: string })[];
}

export type DeviceEventType =
  | "tereo.auth.device.enrolled"
  | "tereo.auth.device.reenrolled"
  | "tereo.auth.device.keys-rotated"
  | "tereo.auth.device.updated"
  | "tereo.auth.device.moved"
  | "tereo.auth.device.expired"
  | "tereo.auth.device.revoked";

export interface DeviceEventOwner {
  type: "user" | "organization";
  id: string;
}

/** What every device event's `data` carries. */
export interface DeviceEventData {
  deviceId: string;
  clientId: string;
  serviceId: string;
  organizationId: string;
  owner: DeviceEventOwner;
  status: "active" | "reenrolment_required" | "revoked";
}

export interface DeviceUpdatedEventData extends DeviceEventData {
  name: string;
}

export interface DeviceMovedEventData extends DeviceEventData {
  from: DeviceEventOwner;
  to: DeviceEventOwner;
  history: "keep" | "purge";
  reenrolmentRequired: boolean;
}

export interface DeviceRemovedEventData extends DeviceEventData {
  reason: "moved" | "idle" | "admin" | "owner" | "self";
}

/** The webhook body for a device event, discriminated by `eventType`. */
export type DeviceEvent =
  | { eventType: "tereo.auth.device.updated"; data: DeviceUpdatedEventData }
  | { eventType: "tereo.auth.device.moved"; data: DeviceMovedEventData }
  | {
      eventType: "tereo.auth.device.expired" | "tereo.auth.device.revoked";
      data: DeviceRemovedEventData;
    }
  | {
      eventType:
        | "tereo.auth.device.enrolled"
        | "tereo.auth.device.reenrolled"
        | "tereo.auth.device.keys-rotated";
      data: DeviceEventData;
    };
