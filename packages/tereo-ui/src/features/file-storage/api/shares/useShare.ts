import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";
import type { Share } from "./types";

/** One share, with its ETag: what an edit starts from. */
const useShare = (
  bucketName: string,
  id: string | undefined,
  enabled = true
) => {
  const axios = useAxios("fileService");

  return useQuery<Share>({
    queryKey: ["share", bucketName, id],
    enabled: enabled && !!bucketName && !!id,
    ...VERSIONED,
    queryFn: async () =>
      versioned(
        await axios.get<Share>(`/buckets/${bucketName}/shares/by-id/${id}`)
      ),
  });
};

export default useShare;
