import { lazy } from "react";

// Page components load as separate chunks, one per route.
export const ApiDocsPage = lazy(() =>
  import("./components/ApiDocsPage").then((m) => ({ default: m.ApiDocsPage }))
);
