import { lazy } from "react";

// Public API barrel for the webhooks feature.

export { default as useWebhooksOrganization } from "./hooks/useWebhooksOrganization";

// Page components load as separate chunks, one per route.
export const EventTypeList = lazy(() =>
  import("./components/event-types/EventTypeList").then((m) => ({
    default: m.EventTypeList,
  }))
);

export const WebhookEndpointDetail = lazy(() =>
  import("./components/endpoints/WebhookEndpointDetail").then((m) => ({
    default: m.WebhookEndpointDetail,
  }))
);

export const WebhookEndpointList = lazy(() =>
  import("./components/endpoints/WebhookEndpointList").then((m) => ({
    default: m.WebhookEndpointList,
  }))
);

export const WebhooksOrganizationLayout = lazy(() =>
  import("./components/organization/WebhooksOrganizationLayout").then((m) => ({
    default: m.WebhooksOrganizationLayout,
  }))
);
