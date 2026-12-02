import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import type { FileServiceObject } from "./types";
import { useAxios } from "@/lib/auth";

/** One object by its id, with its ETag: what an edit starts from. */
const useObject = (bucketName: string, id: string, enabled = true) => {
  const axios = useAxios("fileService");

  return useQuery<FileServiceObject>({
    queryKey: ["object", bucketName, id],
    enabled: enabled && !!bucketName && !!id,
    ...VERSIONED,
    queryFn: async () =>
      versioned(
        await axios.get<FileServiceObject>(
          `/buckets/${bucketName}/objects/by-id/${id}`
        )
      ),
  });
};

export default useObject;
