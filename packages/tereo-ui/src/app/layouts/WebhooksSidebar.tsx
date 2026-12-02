import { faList, faPlug } from "@fortawesome/free-solid-svg-icons";
import { useWebhooksOrganization } from "@/features/webhooks";
import { Sidebar, SidebarNavLink } from "@kosmeo-ui/react";
import { NavLink } from "react-router";
import { useAuth } from "@/lib/auth";

export const WebhooksSidebar = () => {
  const { hasPermission } = useAuth();
  const { search } = useWebhooksOrganization();

  return (
    <Sidebar>
      {hasPermission("tereo.webhooks.read") && (
        <SidebarNavLink
          as={NavLink}
          to={{ pathname: "/webhooks/endpoints", search }}
          icon={faPlug}
        >
          Endpoints
        </SidebarNavLink>
      )}
      {hasPermission("tereo.webhooks.event-types.read") && (
        <SidebarNavLink
          as={NavLink}
          to={{ pathname: "/webhooks/event-types", search }}
          icon={faList}
        >
          Event Types
        </SidebarNavLink>
      )}
    </Sidebar>
  );
};
