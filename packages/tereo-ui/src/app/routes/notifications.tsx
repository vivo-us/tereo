import { ConnectionList, NotificationLog } from "@/features/notifications";
import { NotificationsSidebar } from "@/app/layouts/NotificationsSidebar";
import { SectionLayout } from "@/app/layouts/SectionLayout";
import type { RouteObject } from "react-router";
import { RequireAuth } from "@/features/auth";
import { Navigate } from "react-router";
import { suspended } from "./lazy";

export const notificationsRoute: RouteObject = {
  path: "notifications",
  element: (
    <SectionLayout title="Notifications" sidebar={<NotificationsSidebar />} />
  ),
  handle: { title: "Notifications" },
  children: [
    {
      index: true,
      element: <Navigate to="/notifications/log" replace />,
    },
    {
      path: "log",
      handle: { title: "Log" },
      element: (
        <RequireAuth requiredPermission="tereo.notifications.deliveries.read">
          {suspended(NotificationLog)}
        </RequireAuth>
      ),
    },
    {
      path: "connections",
      handle: { title: "Connections" },
      element: (
        <RequireAuth requiredPermission="tereo.notifications.deliveries.read">
          {suspended(ConnectionList)}
        </RequireAuth>
      ),
    },
  ],
};
