import type { CoreError } from "@/features/notifications/api/errorMessage";
import { errorMessage } from "@/features/notifications/api/errorMessage";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CONNECTIONS_KEY } from "./useConnections";
import { ifMatch, isConflict } from "@/lib/etag";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";
import type {
  NotificationConnection,
  UpdateConnectionInput,
} from "@/features/notifications/api/types";

/** `PATCH /v1/admin/notifications/connections/:id` — omitted fields keep their value, secrets included. */
const useUpdateConnection = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  const mutationFn = async ({
    id,
    etag,
    data,
  }: {
    id: string;
    /** The ETag of the connection the change was made to. */
    etag: string | undefined;
    data: UpdateConnectionInput;
  }): Promise<NotificationConnection> => {
    const res = await axios.patch(
      `/v1/admin/notifications/connections/${id}`,
      data,
      ifMatch(etag)
    );
    return res.data;
  };

  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CONNECTIONS_KEY });
      toast.success("Connection updated");
    },
    onError: (error: CoreError) => {
      if (isConflict(error)) return;
      toast.error(errorMessage(error, "Failed to update connection"));
    },
  });
};

export default useUpdateConnection;
