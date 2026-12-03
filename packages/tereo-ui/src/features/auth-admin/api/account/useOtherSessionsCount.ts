import type { ListPage } from "@/hooks/useLoadMoreList";
import { useQuery } from "@tanstack/react-query";
import type { AccountSession } from "./types";
import { useAxios } from "@/lib/auth";

/** How many active sessions the caller has besides the current one. */
const useOtherSessionsCount = () => {
  const axios = useAxios("auth");
  return useQuery({
    queryKey: ["account", "sessions", "others", "count"],
    queryFn: async () => {
      const res = await axios.get<ListPage<AccountSession>>(
        "/v1/account/sessions",
        { params: { excludeCurrent: "true", includeTotal: "true", limit: 1 } }
      );
      return res.data.total ?? res.data.data.length;
    },
  });
};

export default useOtherSessionsCount;
