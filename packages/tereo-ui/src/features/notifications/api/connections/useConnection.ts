import type { NotificationConnection } from "@/features/notifications/api/types";
import { CONNECTIONS_KEY } from "./useConnections";
import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** `GET /v1/admin/notifications/connections/:id`, with its ETag: what an edit starts from. */
const useConnection = (id: string | undefined, enabled = true) => {
  const axios = useAxios("auth");

  return useQuery({
    queryKey: [...CONNECTIONS_KEY, id],
    queryFn: async (): Promise<NotificationConnection> =>
      versioned(await axios.get(`/v1/admin/notifications/connections/${id}`)),
    ...VERSIONED,
    enabled: !!id && enabled,
  });
};

export default useConnection;
