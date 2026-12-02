import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAuth, useAxios } from "@/lib/auth";
import type { Bucket } from "./types";

const useBucket = (bucketName: string, enabled = true) => {
  const { hasPermission } = useAuth();
  const axios = useAxios("fileService");

  const queryFn = async (): Promise<Bucket> => {
    const res = await axios.get(`/buckets/${bucketName}`);
    return versioned(res);
  };

  return useQuery({
    queryKey: ["bucket", bucketName],
    queryFn,
    ...VERSIONED,
    enabled:
      enabled && !!bucketName && hasPermission("tereo.files.buckets.read"),
  });
};

export default useBucket;
