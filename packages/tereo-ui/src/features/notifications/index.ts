import { lazy } from "react";

// Public API barrel for the notifications feature.

export type { NotificationChannel, NotificationConnection } from "./api/types";

// Page components load as separate chunks, one per route.
export const ConnectionList = lazy(() =>
  import("./components/connections/ConnectionList").then((m) => ({
    default: m.ConnectionList,
  }))
);

export const NotificationLog = lazy(() =>
  import("./components/log/NotificationLog").then((m) => ({
    default: m.NotificationLog,
  }))
);
