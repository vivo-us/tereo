import type { ConnectRefusal } from "@tereo-io/sdk/realtime";

/** A handshake refusal: the client reads the code as `connect_error.message`. */
export const refusal = (code: ConnectRefusal): Error => new Error(code);
