import { lazy } from "react";

// Page components load as separate chunks, one per route.
export const AuditLogList = lazy(() =>
  import("./components/AuditLogList").then((m) => ({ default: m.AuditLogList }))
);

export const EntityHistory = lazy(() =>
  import("./components/EntityHistory").then((m) => ({
    default: m.EntityHistory,
  }))
);
