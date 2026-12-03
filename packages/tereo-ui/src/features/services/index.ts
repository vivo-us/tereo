import { lazy } from "react";

// Public API barrel for the services feature.

// Page components load as separate chunks, one per route.
export const ServiceDetail = lazy(() =>
  import("./components/ServiceDetail").then((m) => ({
    default: m.ServiceDetail,
  }))
);

export const ServiceList = lazy(() =>
  import("./components/ServiceList").then((m) => ({ default: m.ServiceList }))
);
