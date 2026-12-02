import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { ShimError } from "./hc.mjs";
import { isProcessAlive } from "./process.mjs";

/**
 * @typedef {{ address?: string, title?: string }} TmuxPane
 *   `address`: hc terminal, once respawn-pane has given the pane a program.
 * @typedef {{ next: number, sessions: string[], windows: string[], panes: Record<string, TmuxPane> }} TmuxSession
 * @typedef {{ lockWaitMs?: number, unownedLockStaleMs?: number, isProcessAlive?: (pid: number) => boolean }} SessionStoreOptions
 *   `lockWaitMs`: how long a call waits for a lock held by a live process.
 *   `unownedLockStaleMs`: age after which a lock with no readable owner counts as abandoned.
 */

/** @param {number} ms */
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** @param {unknown} error */
function errorCode(error) {
  return /** @type {NodeJS.ErrnoException | undefined} */ (error)?.code;
}

/**
 * hc has no tmux server, so the panes of each tmux socket live in one file.
 * Claude Code names the socket after its own pid, which keeps concurrent
 * Claude sessions apart.
 */
export class SessionStore {
  /**
   * @param {string} dir
   * @param {SessionStoreOptions} [options]
   */
  constructor(dir, options = {}) {
    this.dir = dir;
    this.lockWaitMs = options.lockWaitMs ?? 30_000;
    this.unownedLockStaleMs = options.unownedLockStaleMs ?? 60_000;
    this.isProcessAlive = options.isProcessAlive ?? isProcessAlive;
  }

  /** @param {NodeJS.ProcessEnv} [env] */
  static defaultDir(env = process.env) {
    const override = env.HC_TMUX_STATE_DIR?.trim();
    if (override) return override;
    const base = env.LOCALAPPDATA ?? env.TEMP ?? ".";
    return join(base, "herdr-tmux-shim", "state");
  }

  /**
   * @param {string} socket
   * @param {string} extension
   */
  file(socket, extension) {
    if (!/^[A-Za-z0-9_-]+$/.test(socket)) {
      throw new ShimError("invalid_socket", `unsupported socket name ${socket}`);
    }
    return join(this.dir, `${socket}.${extension}`);
  }

  /**
   * @param {string} socket
   * @returns {TmuxSession}
   */
  read(socket) {
    const file = this.file(socket, "json");
    if (existsSync(file)) {
      try {
        return JSON.parse(readFileSync(file, "utf8"));
      } catch {
        // an unreadable file is treated as an empty session
      }
    }
    return { next: 1, sessions: [], windows: [], panes: {} };
  }

  /**
   * Replaces the file in one step so a reader never sees half a record.
   * @param {string} socket
   * @param {TmuxSession} session
   */
  write(socket, session) {
    mkdirSync(this.dir, { recursive: true });
    const file = this.file(socket, "json");
    const pending = `${file}.${process.pid}.tmp`;
    writeFileSync(pending, JSON.stringify(session));
    renameSync(pending, file);
  }

  /** @param {string} socket */
  remove(socket) {
    rmSync(this.file(socket, "json"), { force: true });
  }

  sockets() {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -5));
  }

  /**
   * A lock is abandoned when the process that wrote it is gone. A holder that
   * is alive keeps its lock however long its hc calls take.
   * @param {string} lock
   */
  lockAbandoned(lock) {
    let owner;
    try {
      owner = readFileSync(lock, "utf8");
    } catch (error) {
      // Gone already: not abandoned, simply free. Anything else is unknown.
      if (errorCode(error) === "ENOENT") return false;
      owner = "";
    }
    const pid = Number.parseInt(owner.split(":")[0] ?? "", 10);
    if (Number.isInteger(pid) && pid > 0) return !this.isProcessAlive(pid);
    try {
      // No readable owner (a holder died between create and write).
      return Date.now() - statSync(lock).mtimeMs > this.unownedLockStaleMs;
    } catch {
      return false;
    }
  }

  /**
   * Runs `action` while holding the socket's lock file.
   * @template T
   * @param {string} socket
   * @param {() => T} action
   * @returns {T}
   */
  locked(socket, action) {
    mkdirSync(this.dir, { recursive: true });
    const lock = this.file(socket, "lock");
    const owner = `${process.pid}:${randomBytes(6).toString("hex")}`;
    const deadline = Date.now() + this.lockWaitMs;
    for (;;) {
      try {
        writeFileSync(lock, owner, { flag: "wx" });
        break;
      } catch (error) {
        // Only "someone holds it" is worth waiting for; a directory that
        // cannot be written would otherwise spin here forever.
        if (errorCode(error) !== "EEXIST") {
          throw new ShimError(
            "lock_failed",
            `cannot lock socket ${socket}: ${/** @type {Error} */ (error).message}`,
          );
        }
      }
      if (this.lockAbandoned(lock)) {
        // Renaming is atomic: of several processes that see the same
        // abandoned lock, one takes it away and the rest find it gone.
        const taken = `${lock}.${owner.replace(":", "-")}.stale`;
        try {
          renameSync(lock, taken);
          rmSync(taken, { force: true });
        } catch {
          // another process took it first
        }
        continue;
      }
      if (Date.now() > deadline) {
        throw new ShimError("session_locked", `socket ${socket} is busy`);
      }
      sleep(50);
    }
    try {
      return action();
    } finally {
      try {
        // Never remove a lock that has since passed to another process.
        if (readFileSync(lock, "utf8") === owner) rmSync(lock, { force: true });
      } catch {
        // already gone
      }
    }
  }
}
