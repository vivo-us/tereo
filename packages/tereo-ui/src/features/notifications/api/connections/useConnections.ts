import type { NotificationConnection } from "@/features/notifications/api/types";
import useLoadMoreList from "@/hooks/useLoadMoreList";
import { useAuth, useAxios } from "@/lib/auth";

export const CONNECTIONS_KEY = ["notification-connections"];

/** `GET /v1/admin/notifications/connections`, by slug, a page at a time. */
const useConnections = () => {
  const { hasPermission } = useAuth();
  return useLoadMoreList<NotificationConnection>({
    axios: useAxios("auth"),
    queryKey: CONNECTIONS_KEY,
    endpoint: "/v1/admin/notifications/connections",
    enabled: hasPermission("tereo.notifications.deliveries.read"),
  });
};

export default useConnections;
