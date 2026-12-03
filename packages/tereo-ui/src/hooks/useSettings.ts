import type { SystemSettings } from "@/lib/types/settings";
import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";

/** Pass `enabled: false` when the viewer lacks `tereo.settings.read`. */
const useSettings = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<SystemSettings> => {
    const res = await axios.get("/v1/admin/settings");
    return versioned(res);
  };

  return useQuery({
    queryKey: ["settings"],
    enabled,
    queryFn,
    ...VERSIONED,
  });
};

export default useSettings;
