import { createClientAssertion, createDpopProof } from "./proofs.js";
import { generateDeviceKey, registrationJwk } from "./jwk.js";
import { parseState, serializeState } from "./state.js";
import type { RegistrationMetadata } from "./state.js";
import { trimTrailingSlashes } from "../url.js";
import { DeviceClientError } from "./errors.js";
import type { KeyStore } from "./keyStore.js";
import type { DeviceKey } from "./jwk.js";
import type {
  PendingRegistration,
  Registration,
  StoredState,
} from "./state.js";

const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
const JWT_BEARER_ASSERTION =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
const RETRIES = 4;
/** Core's initial access token lives 300 seconds; a little less leaves time to use it. */
const INITIAL_TOKEN_SECONDS = 270;

export interface DevicePrompt {
  userCode: string;
  verificationUri: string;
  /** The verification URI with the code in it: what a QR code should encode. */
  verificationUriComplete: string;
  expiresInSeconds: number;
}

export interface EnrolOptions {
  /** Shown to the approver. At most 100 characters. */
  name: string;
  /** Shown to the approver. At most 500 characters. */
  description?: string;
  /** Shown to the approver, and registered with the device. At most 255 characters. */
  softwareId?: string;
  /** Shown to the approver, and registered with the device. At most 64 characters. */
  softwareVersion?: string;
  /** Show the code to a person; polling starts after it returns. */
  onPrompt: (prompt: DevicePrompt) => void | Promise<void>;
  /** Default ES256. Must be one of the service's `allowedKeyAlgorithms`. */
  algorithm?: "ES256" | "ES384" | "ES512";
  /** Stops the enrolment, polling included; the call rejects with the signal's reason. */
  signal?: AbortSignal;
}

/** `name` defaults to the one the device enrolled with. */
export type ReenrolOptions = Omit<EnrolOptions, "name"> & { name?: string };

/** The enrolled device as core knows it. */
export interface DeviceInfo {
  deviceId: string;
  /** The device's own OAuth client, the `sub` of its access tokens. */
  clientId: string;
}

export interface DeviceClientOptions {
  /** Core's PUBLIC_URL; its endpoints come from its discovery document. */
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
  /**
   * Enrols when the key store is empty, re-enrols when core asks for it, and
   * otherwise returns the device. Throws with `revoked` for a revoked device.
   */
  ensureEnrolled(options: EnrolOptions): Promise<DeviceInfo>;
  enrol(options: EnrolOptions): Promise<DeviceInfo>;
  /** Enrols the stored device again with a new key, after core sent it back to enrolment. */
  reenrol(options: ReenrolOptions): Promise<DeviceInfo>;
  /** A cached access token, renewed shortly before it expires. */
  getAccessToken(): Promise<string>;
  /** Registers a new key beside the current one, switches to it, then drops the old one. */
  rotateKey(options?: {
    algorithm?: "ES256" | "ES384" | "ES512";
  }): Promise<DeviceInfo>;
  /** Deletes the registration (the device is revoked) and clears the key store. */
  unenrol(): Promise<void>;
  /** The stored device, or null when not enrolled. */
  getDevice(): Promise<DeviceInfo | null>;
}

interface Discovery {
  token_endpoint: string;
  device_authorization_endpoint: string;
  registration_endpoint: string;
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
  signal?: AbortSignal;
}

interface CallResult {
  status: number;
  body: Record<string, unknown>;
}

/** No answer came back, so core may or may not have acted on the request. */
class NoAnswer extends Error {}

const form = (values: Record<string, string>) =>
  new URLSearchParams(values).toString();

const info = (registration: Registration): DeviceInfo => ({
  deviceId: registration.deviceId,
  clientId: registration.clientId,
});

const errorOf = (res: CallResult) => {
  const code =
    typeof res.body.error === "string" ? res.body.error : `http_${res.status}`;
  const description =
    typeof res.body.error_description === "string"
      ? res.body.error_description
      : code;
  return { code, description };
};

const failure = (res: CallResult): DeviceClientError => {
  const { code, description } = errorOf(res);
  return new DeviceClientError(code, description, { status: res.status });
};

/**
 * A refused token request. `invalid_client` means core no longer holds the
 * device's keys, which it drops when it sends a device back to enrolment;
 * `unauthorized_client` says why in its description, or in
 * `tereo_device_status` where core sends one.
 */
const tokenFailure = (res: CallResult): DeviceClientError => {
  const { code, description } = errorOf(res);
  const status =
    typeof res.body.tereo_device_status === "string"
      ? res.body.tereo_device_status
      : undefined;
  const revoked =
    code === "unauthorized_client" &&
    (status === "revoked" || (!status && /revoked/i.test(description)));
  const needsReenrolment =
    code === "invalid_client" ||
    (code === "unauthorized_client" &&
      (status === "reenrolment_required" ||
        (!status && /re-?enrol/i.test(description))));
  return new DeviceClientError(code, description, {
    status: res.status,
    revoked,
    needsReenrolment,
  });
};

const retryable = (err: unknown) =>
  err instanceof NoAnswer ||
  (err instanceof DeviceClientError && (err.status ?? 0) >= 500);

export function createDeviceClient(options: DeviceClientOptions): DeviceClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const issuer = trimTrailingSlashes(options.issuer);
  const { keyStore } = options;

  let discovery: Promise<Discovery> | undefined;
  let dpopNonce: string | undefined;
  let cached: { token: string; refreshAt: number } | undefined;
  let inflight: Promise<string> | undefined;

  async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (options.sleep) {
      await options.sleep(ms);
    } else {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(done, ms);
        function done() {
          signal?.removeEventListener("abort", abort);
          resolve();
        }
        function abort() {
          clearTimeout(timer);
          reject(signal!.reason);
        }
        signal?.addEventListener("abort", abort, { once: true });
      });
    }
    signal?.throwIfAborted();
  }

  async function call(input: CallInput): Promise<CallResult> {
    for (let attempt = 0; ; attempt++) {
      input.signal?.throwIfAborted();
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
      let res: Response;
      let text: string;
      try {
        res = await doFetch(input.url, {
          method: input.method,
          headers,
          body: input.body,
          signal: input.signal,
        });
        text = await res.text();
      } catch (err) {
        if (input.signal?.aborted) throw input.signal.reason;
        throw new NoAnswer((err as Error).message);
      }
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

  /** Retries a request that got no answer or a 5xx, with backoff. */
  async function withRetries<T>(
    run: (attempt: number) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run(attempt);
      } catch (err) {
        if (!retryable(err) || attempt >= RETRIES) {
          if (err instanceof NoAnswer) {
            throw new DeviceClientError(
              "temporarily_unavailable",
              `core did not answer: ${err.message}`
            );
          }
          throw err;
        }
        await sleep(500 * 2 ** attempt, signal);
      }
    }
  }

  function discover(signal?: AbortSignal): Promise<Discovery> {
    discovery ??= (async () => {
      const res = await withRetries(async () => {
        const r = await call({
          method: "GET",
          url: `${issuer}/.well-known/oauth-authorization-server`,
          signal,
        });
        if (r.status !== 200) throw failure(r);
        return r;
      }, signal);
      const b = res.body;
      if (
        typeof b.issuer !== "string" ||
        trimTrailingSlashes(b.issuer) !== issuer ||
        typeof b.token_endpoint !== "string" ||
        typeof b.device_authorization_endpoint !== "string" ||
        typeof b.registration_endpoint !== "string"
      ) {
        throw new DeviceClientError(
          "invalid_discovery",
          "core's discovery document names another issuer or lacks the device endpoints"
        );
      }
      return {
        token_endpoint: b.token_endpoint,
        device_authorization_endpoint: b.device_authorization_endpoint,
        registration_endpoint: b.registration_endpoint,
      };
    })();
    discovery.catch(() => {
      discovery = undefined;
    });
    return discovery;
  }

  async function load(): Promise<StoredState | null> {
    const text = await keyStore.load();
    return text === null ? null : parseState(text);
  }

  const save = (state: StoredState) => keyStore.save(serializeState(state));

  async function requireRegistered(): Promise<
    StoredState & { registration: Registration }
  > {
    const state = await load();
    if (!state?.registration) {
      throw new DeviceClientError(
        "not_enrolled",
        "this device is not enrolled"
      );
    }
    return state as StoredState & { registration: Registration };
  }

  /** RFC 8628 sections 3.1 to 3.5: the code, the prompt, then polling until a person decides. */
  async function obtainInitialToken(
    key: DeviceKey,
    opts: ReenrolOptions,
    deviceId: string | undefined
  ): Promise<string> {
    const { signal } = opts;
    const { device_authorization_endpoint, token_endpoint } =
      await discover(signal);
    const authz = await call({
      method: "POST",
      url: device_authorization_endpoint,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      dpopKey: key,
      signal,
      body: form({
        client_id: options.clientId,
        ...(opts.name ? { device_name: opts.name } : {}),
        ...(opts.description ? { device_description: opts.description } : {}),
        ...(opts.softwareId ? { software_id: opts.softwareId } : {}),
        ...(opts.softwareVersion
          ? { software_version: opts.softwareVersion }
          : {}),
        ...(deviceId ? { device_id: deviceId } : {}),
      }),
    }).catch((err: unknown) => {
      if (err instanceof NoAnswer) {
        throw new DeviceClientError("temporarily_unavailable", err.message);
      }
      throw err;
    });
    if (authz.status !== 200) throw failure(authz);
    const b = authz.body;
    const expiresIn = Number(b.expires_in);
    let interval = Number(b.interval ?? 5);
    const verificationUri = String(b.verification_uri);
    await opts.onPrompt({
      userCode: String(b.user_code),
      verificationUri,
      verificationUriComplete: String(
        b.verification_uri_complete ?? verificationUri
      ),
      expiresInSeconds: expiresIn,
    });

    const deadline = now() + expiresIn * 1000;
    for (;;) {
      await sleep(interval * 1000, signal);
      if (now() >= deadline) {
        throw new DeviceClientError("expired_token", "the code expired");
      }
      let poll: CallResult;
      try {
        poll = await call({
          method: "POST",
          url: token_endpoint,
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          dpopKey: key,
          signal,
          body: form({
            grant_type: DEVICE_CODE_GRANT,
            device_code: String(b.device_code),
            client_id: options.clientId,
          }),
        });
      } catch (err) {
        // A lost poll changes nothing: the next one asks again.
        if (err instanceof NoAnswer) continue;
        throw err;
      }
      if (poll.status === 200) return String(poll.body.access_token);
      if (poll.body.error === "slow_down") {
        interval += 5;
      } else if (
        poll.body.error !== "authorization_pending" &&
        poll.status < 500
      ) {
        throw failure(poll);
      }
    }
  }

  /**
   * RFC 7591 registration with the single-use initial token. Retried while
   * no answer comes back; an `invalid_token` after a lost answer (or on a
   * resumed registration) means core spent the token on a registration the
   * device never heard about.
   */
  async function register(
    key: DeviceKey,
    pending: PendingRegistration,
    resumed: boolean,
    signal: AbortSignal | undefined
  ): Promise<Omit<Registration, "name">> {
    const { registration_endpoint } = await discover(signal);
    const { metadata } = pending;
    let lostAnswer = resumed;
    const res = await withRetries(async () => {
      let r: CallResult;
      try {
        r = await call({
          method: "POST",
          url: registration_endpoint,
          headers: { "Content-Type": "application/json" },
          dpopKey: key,
          accessToken: pending.initialToken,
          signal,
          body: JSON.stringify({
            client_name: metadata.name,
            jwks: { keys: [registrationJwk(key)] },
            token_endpoint_auth_method: "private_key_jwt",
            grant_types: ["client_credentials"],
            ...(metadata.softwareId
              ? { software_id: metadata.softwareId }
              : {}),
            ...(metadata.softwareVersion
              ? { software_version: metadata.softwareVersion }
              : {}),
          }),
        });
      } catch (err) {
        if (err instanceof NoAnswer) lostAnswer = true;
        throw err;
      }
      if (r.status >= 500) lostAnswer = true;
      if (r.status !== 201) throw failure(r);
      return r;
    }, signal).catch((err: unknown) => {
      if (
        lostAnswer &&
        err instanceof DeviceClientError &&
        err.code === "invalid_token"
      ) {
        throw new DeviceClientError(
          "registration_lost",
          "core may have registered this device without its answer arriving; enrol again, and revoke any stray device in the admin UI",
          { status: err.status }
        );
      }
      throw err;
    });
    const r = res.body;
    return {
      clientId: String(r.client_id),
      deviceId: String(r.tereo_device_id),
      registrationAccessToken: String(r.registration_access_token),
      registrationClientUri: String(r.registration_client_uri),
    };
  }

  /**
   * Finishes a registration: the key and the initial token are saved first,
   * so a crash before core answers can be resumed by the next enrolment
   * while the token lasts.
   */
  async function finishRegistration(
    state: StoredState,
    resumed: boolean,
    signal: AbortSignal | undefined
  ): Promise<DeviceInfo> {
    const pending = state.pending!;
    const key = state.keys[0];
    try {
      const fresh = await register(key, pending, resumed, signal);
      const registration: Registration = {
        ...fresh,
        name: pending.metadata.name,
      };
      await save({ v: 1, keys: [key], registration });
      cached = undefined;
      return info(registration);
    } catch (err) {
      // The token is spent or refused: what was registered before stays.
      if (
        err instanceof DeviceClientError &&
        err.code !== "temporarily_unavailable"
      ) {
        if (state.registration) {
          await save({
            v: 1,
            keys: state.keys,
            registration: state.registration,
          });
        } else {
          await keyStore.clear();
        }
      }
      throw err;
    }
  }

  async function runEnrolment(
    opts: ReenrolOptions,
    previous: StoredState | null
  ): Promise<DeviceInfo> {
    const { signal } = opts;
    signal?.throwIfAborted();
    if (previous?.pending && previous.pending.expiresAt > now()) {
      return finishRegistration(previous, true, signal);
    }
    const registration = previous?.registration;
    const name = opts.name ?? registration?.name;
    const key = generateDeviceKey(opts.algorithm ?? "ES256");
    const initialToken = await obtainInitialToken(
      key,
      { ...opts, name },
      registration?.deviceId
    );
    const metadata: RegistrationMetadata = {
      name,
      softwareId: opts.softwareId,
      softwareVersion: opts.softwareVersion,
    };
    const state: StoredState = {
      v: 1,
      keys: [key],
      ...(registration ? { registration } : {}),
      pending: {
        initialToken,
        expiresAt: now() + INITIAL_TOKEN_SECONDS * 1000,
        metadata,
      },
    };
    await save(state);
    return finishRegistration(state, false, signal);
  }

  async function requestToken(
    state: StoredState & { registration: Registration },
    key: DeviceKey
  ): Promise<CallResult> {
    const { token_endpoint } = await discover();
    return withRetries(async () => {
      const res = await call({
        method: "POST",
        url: token_endpoint,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form({
          grant_type: "client_credentials",
          client_assertion_type: JWT_BEARER_ASSERTION,
          client_assertion: createClientAssertion({
            key,
            clientId: state.registration.clientId,
            audience: token_endpoint,
            now: Math.floor(now() / 1000),
          }),
        }),
      });
      if (res.status >= 500) throw failure(res);
      return res;
    });
  }

  /**
   * Tries each stored key in turn: after a rotation whose last answer was
   * lost, core may hold only the newer key or only the older one.
   */
  async function fetchToken(): Promise<string> {
    const state = await requireRegistered();
    let res: CallResult | undefined;
    for (const [index, key] of state.keys.entries()) {
      res = await requestToken(state, key);
      if (res.status === 200) {
        if (index > 0) {
          await save({
            ...state,
            keys: [key, ...state.keys.filter((k) => k !== key)],
          });
        }
        break;
      }
      if (res.body.error !== "invalid_client") break;
    }
    if (res!.status !== 200) {
      cached = undefined;
      throw tokenFailure(res!);
    }
    const expiresIn = Number(res!.body.expires_in);
    // Refresh a little early, but never later than the halfway point of a short token.
    const skew = Math.min(30, expiresIn / 2);
    cached = {
      token: String(res!.body.access_token),
      refreshAt: now() + (expiresIn - skew) * 1000,
    };
    return cached.token;
  }

  /**
   * An RFC 7592 call. Core replaces the registration access token on every
   * use, so the new one is saved before anything else, and a call whose
   * answer was lost is retried once to learn whether core acted on it.
   */
  async function manage(
    state: StoredState & { registration: Registration },
    method: "GET" | "PUT" | "DELETE",
    key: DeviceKey,
    body?: Record<string, unknown>
  ): Promise<{
    state: StoredState & { registration: Registration };
    body: Record<string, unknown>;
  }> {
    const { registration } = state;
    let lostAnswer = false;
    const res = await withRetries(async () => {
      let r: CallResult;
      try {
        r = await call({
          method,
          url: registration.registrationClientUri,
          headers: body ? { "Content-Type": "application/json" } : undefined,
          dpopKey: key,
          accessToken: registration.registrationAccessToken,
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (err) {
        if (err instanceof NoAnswer) lostAnswer = true;
        throw err;
      }
      if (r.status >= 500) lostAnswer = true;
      if (r.status >= 300) throw failure(r);
      return r;
    }).catch((err: unknown) => {
      if (
        lostAnswer &&
        err instanceof DeviceClientError &&
        err.code === "invalid_token"
      ) {
        throw new DeviceClientError(
          "registration_token_lost",
          "core may have replaced the registration access token without its answer arriving; the device still signs in, but must re-enrol to be managed again",
          { status: err.status }
        );
      }
      throw err;
    });
    const next = { ...registration };
    if (typeof res.body.registration_access_token === "string") {
      next.registrationAccessToken = res.body.registration_access_token;
    }
    if (typeof res.body.registration_client_uri === "string") {
      next.registrationClientUri = res.body.registration_client_uri;
    }
    const updated = { ...state, registration: next };
    if (method !== "DELETE") await save(updated);
    return { state: updated, body: res.body };
  }

  const client: DeviceClient = {
    ensureEnrolled: async (opts) => {
      const state = await load();
      if (!state?.registration || state.pending) {
        return runEnrolment(opts, state);
      }
      try {
        await client.getAccessToken();
        return info(state.registration);
      } catch (err) {
        if (err instanceof DeviceClientError && err.needsReenrolment) {
          return runEnrolment(opts, state);
        }
        throw err;
      }
    },

    enrol: async (opts) => {
      const state = await load();
      if (state?.registration) {
        throw new DeviceClientError(
          "already_enrolled",
          "this device is already enrolled; use reenrol, or unenrol first"
        );
      }
      return runEnrolment(opts, state);
    },

    reenrol: async (opts) => runEnrolment(opts, await requireRegistered()),

    getAccessToken: () => {
      if (cached && now() < cached.refreshAt) {
        return Promise.resolve(cached.token);
      }
      inflight ??= fetchToken().finally(() => {
        inflight = undefined;
      });
      return inflight;
    },

    rotateKey: async (opts) => {
      const initial = await requireRegistered();
      const current = initial.keys[0];
      const fresh = generateDeviceKey(opts?.algorithm ?? current.alg);
      // Kept second, so a failure from here on leaves the current key signing.
      const staged = { ...initial, keys: [current, fresh] };
      await save(staged);

      const read = await manage(staged, "GET", current);
      const metadata = { ...read.body };
      delete metadata.registration_access_token;
      delete metadata.registration_client_uri;
      delete metadata.client_id_issued_at;
      delete metadata.tereo_device_id;

      const overlap = await manage(read.state, "PUT", current, {
        ...metadata,
        jwks: { keys: [registrationJwk(fresh), registrationJwk(current)] },
      });
      const switched = { ...overlap.state, keys: [fresh, current] };
      await save(switched);
      cached = undefined;

      // Signed with the new key: proves it registered before the old one goes.
      const dropped = await manage(switched, "PUT", fresh, {
        ...metadata,
        jwks: { keys: [registrationJwk(fresh)] },
      });
      await save({ ...dropped.state, keys: [fresh] });
      return info(dropped.state.registration);
    },

    unenrol: async () => {
      const state = await requireRegistered();
      await manage(state, "DELETE", state.keys[0]);
      cached = undefined;
      await keyStore.clear();
    },

    getDevice: async () => {
      const state = await load();
      return state?.registration ? info(state.registration) : null;
    },
  };
  return client;
}
