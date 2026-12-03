import { WebhooksSidebar } from "@/app/layouts/WebhooksSidebar";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import { suspended } from "./lazy";
import {
  EventTypeList,
  WebhookEndpointDetail,
  WebhookEndpointList,
  WebhooksOrganizationLayout,
} from "@/features/webhooks";

const requires = (permission: string, element: React.ReactNode) => (
  <RequireAuth requiredPermission={permission}>{element}</RequireAuth>
);

export const webhooksRoute: RouteObject = {
  path: "webhooks",
  element: <SectionLayout title="Webhooks" sidebar={<WebhooksSidebar />} />,
  handle: { title: "Webhooks" },
  children: [
    {
      index: true,
      element: <Navigate to="/webhooks/endpoints" replace />,
    },
    {
      element: suspended(WebhooksOrganizationLayout),
      children: [
        {
          path: "endpoints",
          handle: { title: "Webhook Endpoints" },
          element: requires(
            "tereo.webhooks.read",
            suspended(WebhookEndpointList)
          ),
        },
        {
          path: "endpoints/:endpointId",
          element: requires(
            "tereo.webhooks.read",
            suspended(WebhookEndpointDetail)
          ),
        },
      ],
    },
    {
      path: "event-types",
      handle: { title: "Event Types" },
      element: requires(
        "tereo.webhooks.event-types.read",
        suspended(EventTypeList)
      ),
    },
  ],
};
