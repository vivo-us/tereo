import { randomBytes } from "node:crypto";
import type { DeviceKey } from "./jwk.js";
import path from "node:path";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";

/** What a device keeps between runs. `keys[0]` signs; later entries are only still registered. */
export interface DeviceState {
  clientId: string;
  deviceId: string;
  registrationAccessToken: string;
  registrationClientUri: string;
  keys: DeviceKey[];
}

/**
 * Where the state lives. It holds private keys: a hardware-backed or OS
 * keychain store is the app's to supply. `save` must be durable before it
 * resolves, since a registration access token is replaced on every use.
 */
export interface KeyStore {
  load(): Promise<DeviceState | null>;
  save(state: DeviceState): Promise<void>;
  clear?(): Promise<void>;
}

/** A JSON file readable by its owner only, replaced atomically on every save. */
export class FileKeyStore implements KeyStore {
  constructor(private readonly filePath: string) {}

  async load(): Promise<DeviceState | null> {
    let text: string;
    try {
      text = await readFile(this.filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
    return JSON.parse(text) as DeviceState;
  }

  async save(state: DeviceState): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const temp = `${this.filePath}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
      // writeFile's mode is subject to the umask.
      await chmod(temp, 0o600);
      await rename(temp, this.filePath);
    } catch (err) {
      await rm(temp, { force: true });
      throw err;
    }
  }

  async clear(): Promise<void> {
    await rm(this.filePath, { force: true });
  }
}
