import { ServiceDetail, ServiceList } from "@/features/services";
import { ServicesSidebar } from "@/app/layouts/ServicesSidebar";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import { suspended } from "./lazy";

const canRead = (element: React.ReactNode) => (
  <RequireAuth requiredPermission="tereo.services.read">{element}</RequireAuth>
);

export const servicesRoute: RouteObject = {
  path: "services",
  element: <SectionLayout title="Services" sidebar={<ServicesSidebar />} />,
  handle: { title: "Services" },
  children: [
    {
      index: true,
      element: <Navigate to="/services/list" replace />,
    },
    {
      path: "list",
      element: canRead(suspended(ServiceList)),
    },
    {
      path: ":serviceId",
      element: canRead(suspended(ServiceDetail)),
    },
  ],
};
