import { hashFlowToken } from "./crypto.js";
import { randomBytes } from "node:crypto";

/** 32 random bytes, base64url: shown once, in the invite's link. */
export const newInviteToken = (): string =>
  randomBytes(32).toString("base64url");

/** Only this hash is stored; the token is a high-entropy lookup key. */
export const hashInviteToken = (token: string): string => hashFlowToken(token);
