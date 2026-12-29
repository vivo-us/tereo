import type { DeviceKey, DeviceKeyAlgorithm } from "./jwk.js";
import { DeviceClientError } from "./errors.js";

export interface Registration {
  clientId: string;
  deviceId: string;
  registrationAccessToken: string;
  registrationClientUri: string;
  /** What it enrolled as; a re-enrolment sends it again by default. */
  name?: string;
}

export interface RegistrationMetadata {
  name?: string;
  softwareId?: string;
  softwareVersion?: string;
}

/** An initial access token kept until registration succeeds, so a restart can finish it. */
export interface PendingRegistration {
  initialToken: string;
  /** Milliseconds since the epoch. */
  expiresAt: number;
  metadata: RegistrationMetadata;
}

/**
 * What a key store persists, as JSON. `keys[0]` signs; later keys are
 * registered too, or about to be. `v` lets a later format (another kind of
 * signer, say) be read beside this one.
 */
export interface StoredState {
  v: 1;
  keys: DeviceKey[];
  registration?: Registration;
  pending?: PendingRegistration;
}

const ALGORITHMS: readonly DeviceKeyAlgorithm[] = ["ES256", "ES384", "ES512"];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

const isKey = (value: unknown): value is DeviceKey =>
  isObject(value) &&
  isString(value.kid) &&
  ALGORITHMS.includes(value.alg as DeviceKeyAlgorithm) &&
  isObject(value.privateJwk) &&
  value.privateJwk.kty === "EC" &&
  isString(value.privateJwk.d) &&
  isString(value.privateJwk.x) &&
  isString(value.privateJwk.y) &&
  isString(value.privateJwk.crv);

const isRegistration = (value: unknown): value is Registration =>
  isObject(value) &&
  isString(value.clientId) &&
  isString(value.deviceId) &&
  isString(value.registrationAccessToken) &&
  isString(value.registrationClientUri);

const isPending = (value: unknown): value is PendingRegistration =>
  isObject(value) &&
  isString(value.initialToken) &&
  typeof value.expiresAt === "number" &&
  isObject(value.metadata);

const corrupt = (detail: string) =>
  new DeviceClientError(
    "invalid_state",
    `the key store holds no usable device state: ${detail}`
  );

export function parseState(text: string): StoredState {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw corrupt("not JSON");
  }
  if (!isObject(value) || value.v !== 1) throw corrupt("unknown format");
  if (
    !Array.isArray(value.keys) ||
    value.keys.length === 0 ||
    !value.keys.every(isKey)
  ) {
    throw corrupt("no valid keys");
  }
  if (value.registration !== undefined && !isRegistration(value.registration)) {
    throw corrupt("invalid registration");
  }
  if (value.pending !== undefined && !isPending(value.pending)) {
    throw corrupt("invalid pending registration");
  }
  if (!value.registration && !value.pending) {
    throw corrupt("neither registered nor registering");
  }
  return value as unknown as StoredState;
}

export const serializeState = (state: StoredState): string =>
  JSON.stringify(state);
