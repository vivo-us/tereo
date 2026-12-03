import type { NotificationChannelInfo } from "@/features/notifications/api/types";
import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import { useAuth, useAxios } from "@/lib/auth";

/**
 * `GET /v1/admin/notifications/channels`, every page: each channel's
 * settings and secrets JSON Schema, which the connection form needs whole.
 */
const useChannels = () => {
  const { hasPermission } = useAuth();
  const axios = useAxios("auth");

  return useQuery({
    queryKey: ["notification-channels"],
    queryFn: () =>
      fetchAllPages<NotificationChannelInfo>(
        axios,
        "/v1/admin/notifications/channels"
      ),
    enabled: hasPermission("tereo.notifications.deliveries.read"),
    staleTime: Infinity,
  });
};

export default useChannels;
