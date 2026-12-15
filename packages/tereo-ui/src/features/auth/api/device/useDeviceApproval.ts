import { useMutation, useQuery } from "@tanstack/react-query";
import { useAxios } from "@/lib/auth";
import type {
  ApproveBody,
  DeviceApproval,
} from "@/features/auth/components/device/approval";

/** Spaces and the hyphen are not part of a code; core takes it with or without. */
export const normalizeUserCode = (code: string): string =>
  code.replace(/[\s-]/g, "").toUpperCase();

const path = (userCode: string) =>
  `/v1/account/device-approvals/${encodeURIComponent(normalizeUserCode(userCode))}`;

/** The request behind a code: which app, what the device says it is, who may own it. */
export const useDeviceApproval = (userCode: string | null) => {
  const axios = useAxios("auth");
  return useQuery({
    queryKey: ["device-approval", userCode && normalizeUserCode(userCode)],
    enabled: !!userCode && normalizeUserCode(userCode).length > 0,
    // A wrong code counts against the viewer; never retry it.
    retry: false,
    staleTime: Infinity,
    queryFn: async () =>
      (await axios.get<DeviceApproval>(path(userCode!))).data,
  });
};

/** Approves (with the owner) or denies the request. */
export const useDecideDeviceApproval = (userCode: string) => {
  const axios = useAxios("auth");
  return useMutation({
    mutationFn: async (
      decision: { approve: ApproveBody } | { deny: true }
    ): Promise<"approved" | "denied"> => {
      if ("deny" in decision) {
        await axios.post(`${path(userCode)}/deny`);
        return "denied";
      }
      await axios.post(`${path(userCode)}/approve`, decision.approve);
      return "approved";
    },
  });
};
