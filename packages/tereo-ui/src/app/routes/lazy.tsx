import type { ComponentType } from "react";
import { Suspense } from "react";

/**
 * Wraps a lazy page component (exported by a feature's barrel) in a Suspense
 * boundary. Section layouts remain mounted, so a null fallback is intentional:
 * the surrounding chrome stays visible while the page chunk streams in.
 */
export const suspended = (Component: ComponentType) => (
  <Suspense fallback={null}>
    <Component />
  </Suspense>
);
