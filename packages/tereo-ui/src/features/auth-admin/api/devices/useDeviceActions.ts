import { useMutation, useQueryClient } from "@tanstack/react-query";
import { etagOf, ifMatch, versioned } from "@/lib/etag";
import { errorDescriptionOf } from "@/utils/apiErrors";
import type { Device } from "@/lib/types/device";
import { toast } from "react-toastify";
import { useAxios } from "@/lib/auth";

export type DeviceScope = "admin" | "account";

export interface MoveDeviceInput {
  owner: { type: "user"; userId: string } | { type: "organization" };
  history: "keep" | "purge";
  /** Only a move from a user to the organization may keep the key. */
  keepKey?: boolean;
}

/**
 * The writes on a device, through the account endpoints (the owner's own) or
 * the admin ones. Each refreshes every device list and says what happened.
 */
const useDeviceActions = (scope: DeviceScope) => {
  const queryClient = useQueryClient();
  const axios = useAxios("auth");
  const base = `/v1/${scope}/devices`;

  const settle = () => queryClient.invalidateQueries({ queryKey: ["devices"] });
  const failed = (fallback: string) => (error: unknown) =>
    toast.error(errorDescriptionOf(error, fallback));

  const rename = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      // The dialog opens from a list row, which carries no ETag.
      const current = versioned(await axios.get<Device>(`${base}/${id}`));
      return (
        await axios.patch<Device>(
          `${base}/${id}`,
          { name },
          ifMatch(etagOf(current))
        )
      ).data;
    },
    onSuccess: async () => {
      await settle();
      toast.success("Device renamed");
    },
    onError: failed("Failed to rename the device"),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) =>
      (await axios.post<Device>(`${base}/${id}/revoke`)).data,
    onSuccess: async () => {
      await settle();
      toast.success("Device revoked");
    },
    onError: failed("Failed to revoke the device"),
  });

  const move = useMutation({
    mutationFn: async ({ id, ...body }: MoveDeviceInput & { id: string }) =>
      (await axios.post<Device>(`${base}/${id}/move`, body)).data,
    onSuccess: async () => {
      await settle();
      toast.success("Device moved");
    },
    onError: failed("Failed to move the device"),
  });

  const requireReenrolment = useMutation({
    mutationFn: async (id: string) =>
      (await axios.post<Device>(`${base}/${id}/require-reenrolment`)).data,
    onSuccess: async () => {
      await settle();
      toast.success("The device must enroll again");
    },
    onError: failed("Failed to require re-enrollment"),
  });

  return { rename, revoke, move, requireReenrolment };
};

export default useDeviceActions;
