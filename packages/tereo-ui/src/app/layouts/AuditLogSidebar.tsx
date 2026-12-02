import { faClipboardList } from "@fortawesome/free-solid-svg-icons";
import { Sidebar, SidebarNavLink } from "@kosmeo-ui/react";
import { NavLink } from "react-router";
import { useAuth } from "@/lib/auth";

export const AuditLogSidebar = () => {
  const { hasPermission } = useAuth();

  return (
    <Sidebar>
      {hasPermission("tereo.audit.read") && (
        <SidebarNavLink
          as={NavLink}
          to="/audit-log/entries"
          icon={faClipboardList}
        >
          Entries
        </SidebarNavLink>
      )}
    </Sidebar>
  );
};
