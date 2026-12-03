import { lazy } from "react";

// Public API barrel for the setup feature.

export { SetupGate } from "./components/SetupGate";

// Page components load as separate chunks, one per route.
export const SetupPage = lazy(() =>
  import("./components/SetupPage").then((m) => ({ default: m.SetupPage }))
);
