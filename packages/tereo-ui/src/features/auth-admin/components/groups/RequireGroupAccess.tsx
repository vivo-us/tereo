import { useGroupAccess } from "./useGroupAuthority";
import { Navigate } from "react-router";
import type { ReactNode } from "react";

/**
 * Guards a group's pages: `tereo.groups.read`, or authority over some
 * organization's groups. The pages show what the group itself allows.
 */
export const RequireGroupAccess = ({ children }: { children: ReactNode }) => {
  const { canReadAny } = useGroupAccess();
  if (!canReadAny) return <Navigate to="/account" replace />;
  return <>{children}</>;
};
