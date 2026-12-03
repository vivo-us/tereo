import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { AccountSession } from "./types";
import { useAxios } from "@/lib/auth";

/** The caller's active sessions, newest first, a page at a time. */
const useAccountSessions = () =>
  useLoadMoreList<AccountSession>({
    axios: useAxios("auth"),
    queryKey: ["account", "sessions"],
    endpoint: "/v1/account/sessions",
  });

export default useAccountSessions;
