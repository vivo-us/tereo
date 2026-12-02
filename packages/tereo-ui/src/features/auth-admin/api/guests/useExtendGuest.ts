import type { UserDetail } from "@/features/auth-admin/api/users/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { extendGuestErrorMessage } from "./guestErrors";
import { ifMatch, isConflict } from "@/lib/etag";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

const useExtendGuest = () => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");

  return useMutation({
    mutationFn: async (data: {
      id: string;
      /** The ETag of the guest as shown when the admin chose the expiry. */
      etag: string | undefined;
      expiresAt: string;
    }): Promise<UserDetail> => {
      const res = await axios.patch(
        `/v1/admin/guests/${data.id}`,
        { expiresAt: data.expiresAt },
        ifMatch(data.etag)
      );
      return res.data;
    },
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({
        queryKey: ["users", variables.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      await queryClient.invalidateQueries({ queryKey: ["guests-infinite"] });
      toast.success("Guest access updated");
    },
    onError: (error) => {
      if (isConflict(error)) return;
      toast.error(extendGuestErrorMessage(error));
    },
  });
};

export default useExtendGuest;
