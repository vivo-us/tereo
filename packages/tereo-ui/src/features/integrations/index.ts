import { lazy } from "react";

// Public API barrel for the integrations feature.

export type { Integration } from "./api/types";

// Page components load as separate chunks, one per route.
export const IntegrationDetail = lazy(() =>
  import("./components/IntegrationDetail").then((m) => ({
    default: m.IntegrationDetail,
  }))
);

export const IntegrationList = lazy(() =>
  import("./components/IntegrationList").then((m) => ({
    default: m.IntegrationList,
  }))
);
