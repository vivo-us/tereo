// `@tereo-io/sdk/device`: how a non-human agent (a robot, a kiosk, a CLI on a
// server) enrols with core and signs in afterwards. Node only: keys are made
// and used with node:crypto, and FileKeyStore writes with node:fs.

export { createDeviceClient } from "./utils/device/client.js";
export type {
  DeviceClient,
  DeviceClientOptions,
  DeviceInfo,
  DevicePrompt,
  EnrolOptions,
  ReenrolOptions,
} from "./utils/device/client.js";
export { DeviceClientError } from "./utils/device/errors.js";
export type {
  DeviceClientErrorDetails,
  DeviceErrorCode,
} from "./utils/device/errors.js";
export { FileKeyStore } from "./utils/device/keyStore.js";
export type { KeyStore } from "./utils/device/keyStore.js";
