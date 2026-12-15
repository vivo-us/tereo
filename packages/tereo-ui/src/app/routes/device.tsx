import type { RouteObject } from "react-router";
import { DevicePage } from "@/features/auth";
import { suspended } from "./lazy";

// The device sign-in page (RFC 8628's verification URI) is under the root
// layout, so a signed-out visitor is asked to sign in and comes back here,
// code and all.
export const deviceRoute: RouteObject = {
  path: "device",
  handle: { title: "Connect a device" },
  element: <main className="t-main">{suspended(DevicePage)}</main>,
};
