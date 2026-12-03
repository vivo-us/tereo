import useLoadMoreList from "@/hooks/useLoadMoreList";
import type { UserSession } from "./types";
import { useAxios } from "@/lib/auth";

/** The user's active sessions, newest first, a page at a time. */
const useUserSessions = (userId: string) =>
  useLoadMoreList<UserSession>({
    axios: useAxios("auth"),
    queryKey: ["users", userId, "sessions"],
    endpoint: `/v1/admin/users/${userId}/sessions`,
    enabled: !!userId,
  });

export default useUserSessions;
