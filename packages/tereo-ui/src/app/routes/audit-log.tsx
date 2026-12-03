import { AuditLogList, EntityHistory } from "@/features/audit-log";
import { AuditLogSidebar } from "@/app/layouts/AuditLogSidebar";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import { suspended } from "./lazy";

const canRead = (element: React.ReactNode) => (
  <RequireAuth requiredPermission="tereo.audit.read">{element}</RequireAuth>
);

export const auditLogRoute: RouteObject = {
  path: "audit-log",
  element: <SectionLayout title="Audit Log" sidebar={<AuditLogSidebar />} />,
  handle: { title: "Audit Log" },
  children: [
    {
      index: true,
      element: <Navigate to="/audit-log/entries" replace />,
    },
    {
      path: "entries",
      handle: { title: "Entries" },
      element: canRead(suspended(AuditLogList)),
    },
    {
      path: "entity/:entityType/:entityId",
      handle: { title: "Entity History" },
      element: canRead(suspended(EntityHistory)),
    },
  ],
};
