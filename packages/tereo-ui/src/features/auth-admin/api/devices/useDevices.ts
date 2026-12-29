import useLoadMoreList from "@/hooks/useLoadMoreList";
import { useInfiniteCursor } from "@kosmeo-ui/react";
import type { Device } from "@/lib/types/device";
import { useAxios } from "@/lib/auth";

/** Every device the viewer may see, for the Devices page (sort and filters come from its menu). */
export const useInfiniteDevices = () =>
  useInfiniteCursor<Device>({
    axiosInstance: useAxios("auth"),
    endpoint: "/v1/admin/devices",
    queryKey: "devices",
  });

/**
 * A short list of devices, fixed to one owner or organization (`filter` is
 * sent as the list's filter params), a page at a time.
 */
export const useDeviceList = ({
  scope,
  filter = {},
  enabled = true,
}: {
  scope: "admin" | "account";
  filter?: Record<string, string>;
  enabled?: boolean;
}) =>
  useLoadMoreList<Device>({
    axios: useAxios("auth"),
    queryKey: ["devices", scope, filter],
    endpoint: `/v1/${scope}/devices`,
    params: filter,
    enabled,
  });
