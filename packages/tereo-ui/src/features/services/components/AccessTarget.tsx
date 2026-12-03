import type { ServiceAccess } from "@/features/services/api/types";

/** The role or audience, and for another service's role the permissions its approval recorded. */
export const AccessTarget = ({ access }: { access: ServiceAccess }) => (
  <>
    <span className="k-mono">{access.target}</span>
    {access.approvedPermissions && access.approvedPermissions.length > 0 && (
      <div className="k-muted-text">
        Grants{" "}
        <span className="k-mono">{access.approvedPermissions.join(", ")}</span>
      </div>
    )}
  </>
);
