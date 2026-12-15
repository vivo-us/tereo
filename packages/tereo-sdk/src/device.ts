// `@tereo-io/sdk/device`: how a non-human agent (a robot, a kiosk, a CLI on a
// server) enrols with core and signs in afterwards. Node only.

export {
  createDeviceClient,
  DeviceClientError,
} from "./utils/device/client.js";
export type {
  DeviceClient,
  DeviceClientOptions,
  DevicePrompt,
  EnrolOptions,
  ReenrolOptions,
} from "./utils/device/client.js";
export { FileKeyStore } from "./utils/device/keyStore.js";
export type { DeviceState, KeyStore } from "./utils/device/keyStore.js";
export {
  createClientAssertion,
  createDpopProof,
} from "./utils/device/proofs.js";
export type {
  ClientAssertionInput,
  DpopProofInput,
} from "./utils/device/proofs.js";
export { jwkThumbprint } from "./utils/device/jwk.js";
export type { DeviceKey, DeviceKeyAlgorithm } from "./utils/device/jwk.js";
