import { IntegrationDetail, IntegrationList } from "@/features/integrations";
import { IntegrationsSidebar } from "@/app/layouts/IntegrationsSidebar";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import { suspended } from "./lazy";

const canRead = (element: React.ReactNode) => (
  <RequireAuth requiredPermission="tereo.integrations.read">
    {element}
  </RequireAuth>
);

export const integrationsRoute: RouteObject = {
  path: "integrations",
  element: (
    <SectionLayout title="Integrations" sidebar={<IntegrationsSidebar />} />
  ),
  handle: { title: "Integrations" },
  children: [
    {
      index: true,
      element: <Navigate to="/integrations/list" replace />,
    },
    {
      path: "list",
      element: canRead(suspended(IntegrationList)),
    },
    {
      path: ":integrationId",
      element: canRead(suspended(IntegrationDetail)),
    },
  ],
};
