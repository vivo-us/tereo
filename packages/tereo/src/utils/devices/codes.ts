import { randomBytes, randomInt } from "crypto";
import { hashFlowToken } from "../crypto.js";

/** Consonants only (RFC 8628 section 6.1): no vowels to spell words, no look-alikes. */
export const USER_CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
const USER_CODE_LENGTH = 8;

/** How long a device authorization request lasts, in seconds. */
export const DEVICE_CODE_TTL_SECONDS = 600;
/** The polling interval a device starts with, in seconds. */
export const DEVICE_POLL_INTERVAL_SECONDS = 5;
/** What RFC 8628 section 3.5 adds to the interval on `slow_down`. */
export const SLOW_DOWN_STEP_SECONDS = 5;
/** How long the initial access token lasts, in seconds. */
export const INITIAL_ACCESS_TOKEN_TTL_SECONDS = 300;
/** The scope of the initial access token. */
export const REGISTRATION_SCOPE = "tereo:device-registration";

export const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
export const JWT_BEARER_ASSERTION =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

/** A random secret token: device codes, initial and registration access tokens. */
export const newSecretToken = (): string =>
  randomBytes(32).toString("base64url");

export const newUserCode = (): string =>
  Array.from(
    { length: USER_CODE_LENGTH },
    () => USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)]
  ).join("");

/** `BCDFGHJK` as people read it: `BCDF-GHJK`. */
export const formatUserCode = (code: string): string =>
  `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * A user code as typed: any case, with or without its hyphen or spaces. Null
 * when it cannot be one.
 */
export const normalizeUserCode = (input: string): string | null => {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== USER_CODE_LENGTH) return null;
  for (const c of code) if (!USER_CODE_ALPHABET.includes(c)) return null;
  return code;
};

/** What a code or token is stored as. */
export const hashCode = (value: string): string => hashFlowToken(value);
