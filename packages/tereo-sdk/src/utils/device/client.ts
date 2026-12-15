import { createClientAssertion, createDpopProof } from "./proofs.js";
import { generateDeviceKey, registrationJwk } from "./jwk.js";
import type { DeviceKey, DeviceKeyAlgorithm } from "./jwk.js";
import type { DeviceState, KeyStore } from "./keyStore.js";
import { trimTrailingSlashes } from "../url.js";

const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
const JWT_BEARER_ASSERTION =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const TOKEN_RETRIES = 4;

/** An error answer from core (`error` is its OAuth code), or the device client's own refusal. */
export class DeviceClientError extends Error {
  constructor(
    /** OAuth `error` code, e.g. `access_denied`, `expired_token`, `invalid_client`. */
    readonly code: string,
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "DeviceClientError";
  }
}

export interface DevicePrompt {
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  /** Seconds until the code expires. */
  expiresIn: number;
  /** What a QR code should encode: the complete verification URI. */
  qrText: string;
}

export interface EnrolOptions {
  /** Shown to the approver. At most 100 characters. */
  name: string;
  /** At most 500 characters. */
  description?: string;
  softwareId?: string;
  softwareVersion?: string;
  /** Show the code to a person; polling starts after it returns. */
  onPrompt: (prompt: DevicePrompt) => void | Promise<void>;
  /** Default ES256. Must be one of the service's `allowedKeyAlgorithms`. */
  algorithm?: DeviceKeyAlgorithm;
}

export type ReenrolOptions = Omit<EnrolOptions, "name"> & { name?: string };

export interface DeviceClientOptions {
  /** Core's PUBLIC_URL. */
  issuer: string;
  /** The service's enrolment client (`devices.clientId`). */
  clientId: string;
  keyStore: KeyStore;
  fetch?: typeof fetch;
  /** For tests: replaces the wait between polls and retries. */
  sleep?: (ms: number) => Promise<void>;
  /** For tests: milliseconds since the epoch. */
  now?: () => number;
}

export interface DeviceClient {
  enrol(options: EnrolOptions): Promise<DeviceState>;
  /** Enrols again into the stored device, with a new key; for a device that core marked `reenrolment_required`. */
  reenrol(options: ReenrolOptions): Promise<DeviceState>;
  /** A cached access token, renewed shortly before it expires. */
  getAccessToken(): Promise<string>;
  /** Registers a new key, switches to it, then drops the old one. */
  rotateKey(options?: { algorithm?: DeviceKeyAlgorithm }): Promise<DeviceState>;
  /** Deletes the registration (the device is revoked) and the stored state. */
  unenrol(): Promise<void>;
  /** What the key store holds, or null when not enrolled. */
  getState(): Promise<DeviceState | null>;
}

interface Discovery {
  token_endpoint: string;
  device_authorization_endpoint: string;
}

interface Registration {
  client_id: string;
  tereo_device_id: string;
  registration_access_token: string;
  registration_client_uri: string;
  [key: string]: unknown;
}

interface CallInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  /** Signs a DPoP proof with this key. */
  dpopKey?: DeviceKey;
  /** Sent as `Authorization: DPoP <token>` and bound into the proof. */
  accessToken?: string;
}

interface CallResult {
  status: number;
  body: Record<string, unknown>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const form = (values: Record<string, string>) =>
  new URLSearchParams(values).toString();

export function createDeviceClient(options: DeviceClientOptions): DeviceClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const issuer = trimTrailingSlashes(options.issuer);

  let discovery: Promise<Discovery> | undefined;
  let dpopNonce: string | undefined;
  let cached: { token: string; refreshAt: number } | undefined;
  let inflight: Promise<string> | undefined;

  const fail = (res: CallResult): never => {
    const code =
      typeof res.body.error === "string"
        ? res.body.error
        : `http_${res.status}`;
    const description =
      typeof res.body.error_description === "string"
        ? res.body.error_description
        : code;
    throw new DeviceClientError(code, description, res.status);
  };

  async function call(input: CallInput): Promise<CallResult> {
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = { ...input.headers };
      if (input.dpopKey) {
        headers.DPoP = createDpopProof({
          key: input.dpopKey,
          method: input.method,
          url: input.url,
          accessToken: input.accessToken,
          nonce: dpopNonce,
          now: Math.floor(now() / 1000),
        });
      }
      if (input.accessToken) {
        headers.Authorization = `DPoP ${input.accessToken}`;
      }
      const res = await doFetch(input.url, {
        method: input.method,
        headers,
        body: input.body,
      });
      const text = await res.text();
      let body: Record<string, unknown> = {};
      try {
        const parsed: unknown = text ? JSON.parse(text) : {};
        if (parsed && typeof parsed === "object") {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        // A non-JSON body leaves only the status to report.
      }
      const nonce = res.headers.get("DPoP-Nonce");
      if (nonce) dpopNonce = nonce;
      if (
        attempt === 0 &&
        nonce &&
        input.dpopKey &&
        body.error === "use_dpop_nonce"
      ) {
        continue;
      }
      return { status: res.status, body };
    }
  }

  function discover(): Promise<Discovery> {
    discovery ??= (async () => {
      const res = await call({
        method: "GET",
        url: `${issuer}/.well-known/oauth-authorization-server`,
      });
      if (res.status !== 200) fail(res);
      const { token_endpoint, device_authorization_endpoint } = res.body;
      if (
        typeof token_endpoint !== "string" ||
        typeof device_authorization_endpoint !== "string"
      ) {
        throw new DeviceClientError(
          "invalid_discovery",
          "core's discovery document has no device authorization endpoint"
        );
      }
      return { token_endpoint, device_authorization_endpoint };
    })();
    discovery.catch(() => {
      discovery = undefined;
    });
    return discovery;
  }

  async function register(
    key: DeviceKey,
    meta: Pick<
      EnrolOptions,
      "name" | "description" | "softwareId" | "softwareVersion"
    >,
    initialToken: string
  ): Promise<Registration> {
    const res = await call({
      method: "POST",
      url: `${issuer}/oauth/register`,
      headers: { "Content-Type": "application/json" },
      dpopKey: key,
      accessToken: initialToken,
      body: JSON.stringify({
        client_name: meta.name,
        jwks: { keys: [registrationJwk(key)] },
        token_endpoint_auth_method: "private_key_jwt",
        grant_types: ["client_credentials"],
        ...(meta.softwareId ? { software_id: meta.softwareId } : {}),
        ...(meta.softwareVersion
          ? { software_version: meta.softwareVersion }
          : {}),
      }),
    });
    if (res.status !== 201) fail(res);
    return res.body as Registration;
  }

  async function runEnrolment(
    opts: ReenrolOptions,
    deviceId: string | undefined,
    name: string | undefined
  ): Promise<DeviceState> {
    const { device_authorization_endpoint, token_endpoint } = await discover();
    const key = generateDeviceKey(opts.algorithm ?? "ES256");

    const authz = await call({
      method: "POST",
      url: device_authorization_endpoint,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      dpopKey: key,
      body: form({
        client_id: options.clientId,
        ...(name ? { device_name: name } : {}),
        ...(opts.description ? { device_description: opts.description } : {}),
        ...(deviceId ? { device_id: deviceId } : {}),
      }),
    });
    if (authz.status !== 200) fail(authz);
    const b = authz.body;
    const deviceCode = String(b.device_code);
    const expiresIn = Number(b.expires_in);
    let interval = Number(b.interval ?? 5);
    const verificationUri = String(b.verification_uri);
    const verificationUriComplete = String(
      b.verification_uri_complete ?? b.verification_uri
    );
    await opts.onPrompt({
      userCode: String(b.user_code),
      verificationUri,
      verificationUriComplete,
      expiresIn,
      qrText: verificationUriComplete,
    });

    const deadline = now() + expiresIn * 1000;
    let initialToken: string | undefined;
    while (!initialToken) {
      await sleep(interval * 1000);
      if (now() >= deadline) {
        throw new DeviceClientError("expired_token", "the code expired");
      }
      const poll = await call({
        method: "POST",
        url: token_endpoint,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        dpopKey: key,
        body: form({
          grant_type: DEVICE_CODE_GRANT,
          device_code: deviceCode,
          client_id: options.clientId,
        }),
      });
      if (poll.status === 200) {
        initialToken = String(poll.body.access_token);
      } else if (poll.body.error === "slow_down") {
        interval += 5;
      } else if (
        poll.body.error !== "authorization_pending" &&
        poll.status !== 503
      ) {
        fail(poll);
      }
    }

    const registration = await register(
      key,
      { ...opts, name: name ?? "" },
      initialToken
    );
    const state: DeviceState = {
      clientId: registration.client_id,
      deviceId: registration.tereo_device_id,
      registrationAccessToken: registration.registration_access_token,
      registrationClientUri: registration.registration_client_uri,
      keys: [key],
    };
    await options.keyStore.save(state);
    cached = undefined;
    return state;
  }

  async function requireState(): Promise<DeviceState> {
    const state = await options.keyStore.load();
    if (!state) {
      throw new DeviceClientError(
        "not_enrolled",
        "this device is not enrolled"
      );
    }
    return state;
  }

  async function fetchToken(): Promise<string> {
    const state = await requireState();
    const { token_endpoint } = await discover();
    for (let attempt = 0; ; attempt++) {
      const res = await call({
        method: "POST",
        url: token_endpoint,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form({
          grant_type: "client_credentials",
          client_assertion_type: JWT_BEARER_ASSERTION,
          client_assertion: createClientAssertion({
            key: state.keys[0],
            clientId: state.clientId,
            audience: token_endpoint,
            now: Math.floor(now() / 1000),
          }),
        }),
      });
      if (res.status === 200) {
        const expiresIn = Number(res.body.expires_in);
        // Refresh a little early, but never later than the halfway point of a short token.
        const skew = Math.min(30, expiresIn / 2);
        cached = {
          token: String(res.body.access_token),
          refreshAt: now() + (expiresIn - skew) * 1000,
        };
        return cached.token;
      }
      if (res.status === 503 && attempt < TOKEN_RETRIES) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      fail(res);
    }
  }

  /** RFC 7592 call; the replacement registration access token is persisted before anything else. */
  async function manage(
    state: DeviceState,
    method: "GET" | "PUT" | "DELETE",
    key: DeviceKey,
    body?: Record<string, unknown>
  ): Promise<{ state: DeviceState; body: Record<string, unknown> }> {
    const res = await call({
      method,
      url: state.registrationClientUri,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      dpopKey: key,
      accessToken: state.registrationAccessToken,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status >= 300) fail(res);
    const next = { ...state };
    if (typeof res.body.registration_access_token === "string") {
      next.registrationAccessToken = res.body.registration_access_token;
    }
    if (typeof res.body.registration_client_uri === "string") {
      next.registrationClientUri = res.body.registration_client_uri;
    }
    if (method !== "DELETE") await options.keyStore.save(next);
    return { state: next, body: res.body };
  }

  return {
    enrol: async (opts) => {
      if (await options.keyStore.load()) {
        throw new DeviceClientError(
          "already_enrolled",
          "this device is already enrolled; use reenrol, or unenrol first"
        );
      }
      return runEnrolment(opts, undefined, opts.name);
    },

    reenrol: async (opts) => {
      const state = await requireState();
      return runEnrolment(opts, state.deviceId, opts.name);
    },

    getAccessToken: () => {
      if (cached && now() < cached.refreshAt)
        return Promise.resolve(cached.token);
      inflight ??= fetchToken().finally(() => {
        inflight = undefined;
      });
      return inflight;
    },

    rotateKey: async (opts) => {
      const initial = await requireState();
      const current = initial.keys[0];
      const fresh = generateDeviceKey(opts?.algorithm ?? current.alg);

      const read = await manage(initial, "GET", current);
      const metadata = { ...read.body };
      delete metadata.registration_access_token;
      delete metadata.registration_client_uri;
      delete metadata.client_id_issued_at;
      delete metadata.tereo_device_id;

      const overlap = await manage(read.state, "PUT", current, {
        ...metadata,
        jwks: { keys: [registrationJwk(fresh), registrationJwk(current)] },
      });
      const switched: DeviceState = {
        ...overlap.state,
        keys: [fresh, current],
      };
      await options.keyStore.save(switched);
      cached = undefined;

      // Signed with the new key: proves it registered before the old one goes.
      const dropped = await manage(switched, "PUT", fresh, {
        ...metadata,
        jwks: { keys: [registrationJwk(fresh)] },
      });
      const final: DeviceState = { ...dropped.state, keys: [fresh] };
      await options.keyStore.save(final);
      return final;
    },

    unenrol: async () => {
      const state = await requireState();
      await manage(state, "DELETE", state.keys[0]);
      cached = undefined;
      await options.keyStore.clear?.();
    },

    getState: () => options.keyStore.load(),
  };
}
