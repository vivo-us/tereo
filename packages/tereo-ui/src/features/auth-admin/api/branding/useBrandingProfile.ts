import type { BrandingProfile, BrandingTarget } from "./types";
import { VERSIONED, versioned } from "@/lib/etag";
import { useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";
import { targetPath } from "./types";

const useBrandingProfile = (target: BrandingTarget) => {
  const axios = useAxios("auth");

  const queryFn = async (): Promise<BrandingProfile> => {
    const res = await axios.get(targetPath(target));
    return versioned(res);
  };

  return useQuery({
    queryKey: [
      "branding",
      "profile",
      target.kind === "default" ? "default" : target.id,
    ],
    queryFn,
    ...VERSIONED,
  });
};

export default useBrandingProfile;
