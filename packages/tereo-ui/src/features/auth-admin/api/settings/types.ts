import type { SystemSettings, TotpPolicy } from "@/lib/types/settings";

export type { SystemSettings, TotpPolicy };

export interface UpdateSettingsInput {
  totpPolicy?: TotpPolicy;
  totpRecoveryCodeCount?: number;
}
