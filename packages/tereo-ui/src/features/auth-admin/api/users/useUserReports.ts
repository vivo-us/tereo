import fetchAllPages from "@/utils/fetchAllPages";
import { useQuery } from "@tanstack/react-query";
import type { UserReport } from "./types";
import { useAxios } from "@/lib/auth";

/** Direct reports only; the transitive read is for services. */
const useUserReports = (userId: string) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<UserReport[]> => {
    return fetchAllPages<UserReport>(
      axios,
      `/v1/admin/users/${userId}/reports`,
      {
        transitive: "false",
      }
    );
  };

  return useQuery({
    queryKey: ["users", userId, "reports"],
    queryFn,
    enabled: !!userId,
  });
};

export default useUserReports;
