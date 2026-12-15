import { redisCommand, redisKey } from "../redis.js";
import { hashFlowToken } from "../crypto.js";

/**
 * Records a one-time `jti` (a DPoP proof's or a client assertion's) until
 * `ttlSeconds` from now. False when it was seen already. Without Redis it
 * throws 503 `temporarily_unavailable`: a replay cache that cannot answer
 * fails closed, so device credentials stop working until Redis is back.
 */
export const spendJti = async (
  kind: "dpop" | "assertion",
  issuer: string,
  jti: string,
  ttlSeconds: number
): Promise<boolean> => {
  const key = redisKey("device-jti", kind, hashFlowToken(`${issuer}\0${jti}`));
  const result = await redisCommand((redis) =>
    redis.set(key, "1", "EX", Math.max(1, Math.ceil(ttlSeconds)), "NX")
  );
  return result === "OK";
};
