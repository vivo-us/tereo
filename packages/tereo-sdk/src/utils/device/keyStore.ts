import { mkdir, open, rename, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";

/**
 * Where a device keeps its credentials between runs: an opaque string that
 * holds private keys, to be stored as is and readable by the device alone.
 * `save` must be durable before it resolves, since the registration access
 * token inside changes on every management call. One process at a time may
 * use a store: a second writer would overwrite a token the first just
 * received, and lose the registration.
 */
export interface KeyStore {
  load(): Promise<string | null>;
  save(state: string): Promise<void>;
  clear(): Promise<void>;
}

const IGNORED_DIR_SYNC_ERRORS = new Set(["EISDIR", "EPERM", "EINVAL"]);

/** A file readable by its owner only, replaced atomically and durably on every save. */
export class FileKeyStore implements KeyStore {
  constructor(private readonly filePath: string) {}

  async load(): Promise<string | null> {
    let handle;
    try {
      handle = await open(this.filePath, "r");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
    try {
      return await handle.readFile("utf8");
    } finally {
      await handle.close();
    }
  }

  async save(state: string): Promise<void> {
    const dir = path.dirname(this.filePath);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const temp = `${this.filePath}.${randomBytes(6).toString("hex")}.tmp`;
    let handle;
    try {
      handle = await open(temp, "wx", 0o600);
      // open's mode is subject to the umask.
      await handle.chmod(0o600);
      await handle.writeFile(state, "utf8");
      await handle.sync();
      await handle.close();
      handle = undefined;
      await rename(temp, this.filePath);
    } catch (err) {
      await handle?.close().catch(() => undefined);
      await rm(temp, { force: true });
      throw err;
    }
    await syncDirectory(dir);
  }

  async clear(): Promise<void> {
    await rm(this.filePath, { force: true });
    await syncDirectory(path.dirname(this.filePath));
  }
}

// The rename is durable only once the directory entry is; Windows cannot
// open a directory for this, and some filesystems refuse to sync one.
async function syncDirectory(dir: string): Promise<void> {
  let handle;
  try {
    handle = await open(dir, "r");
    await handle.sync();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || IGNORED_DIR_SYNC_ERRORS.has(code ?? "")) return;
    throw err;
  } finally {
    await handle?.close();
  }
}
