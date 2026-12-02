import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** Typed failure that the CLI prints as `herdr-tmux-shim: <code>: <message>`. */
export class ShimError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {string} [hcKind] hc's own error kind (`name_taken`, `usage`, ...) when hc reported one
   */
  constructor(code, message, hcKind) {
    super(message);
    this.name = "ShimError";
    this.code = code;
    this.hcKind = hcKind;
  }
}

/**
 * @typedef {{ address: string, name?: string | null, cwd?: string, state?: string,
 *   parent?: string | null, labels?: Record<string, string> }} HcTerminal
 * @typedef {{ code: number, stdout: string, stderr: string }} HcRunResult
 * @typedef {{ run(args: string[]): HcRunResult }} HcGateway The only place that executes `hc`.
 */

/** @param {NodeJS.ProcessEnv} [env] */
export function resolveHcBinary(env = process.env) {
  const pinned = env.HC_BIN_PATH?.trim();
  if (pinned && isAbsolute(pinned) && existsSync(pinned)) return pinned;
  const local = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Programs", "herdr-core", "hc.exe") : "";
  if (local && existsSync(local)) return local;
  return "hc";
}

/**
 * @param {string} [bin]
 * @param {number} [timeoutMs]
 * @returns {HcGateway}
 */
export function createHcGateway(bin = resolveHcBinary(), timeoutMs = 15_000) {
  return {
    run(args) {
      const result = spawnSync(bin, args, {
        encoding: "utf8",
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      });
      if (result.error) {
        const missing = /** @type {NodeJS.ErrnoException} */ (result.error).code === "ENOENT";
        throw new ShimError(missing ? "hc_binary_missing" : "hc_spawn_failed", result.error.message);
      }
      return { code: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
    },
  };
}

/**
 * @param {string} code
 * @param {HcRunResult} result
 */
function failure(code, result) {
  const text = (result.stderr || result.stdout).trim();
  try {
    const parsed = JSON.parse(text);
    if (parsed?.error?.message) return new ShimError(code, parsed.error.message, parsed.error.kind);
  } catch {
    // plain text failure
  }
  return new ShimError(code, text.slice(0, 300) || `hc exited with ${result.code}`);
}

/** Semantic hc operations used by the tmux command handlers. */
export class HcClient {
  /** @param {HcGateway} gateway */
  constructor(gateway) {
    this.gateway = gateway;
  }

  serverRunning() {
    return this.gateway.run(["server", "status", "--json"]).code === 0;
  }

  /**
   * Null when the terminal does not exist.
   * @param {string} address
   * @returns {HcTerminal | null}
   */
  get(address) {
    const result = this.gateway.run(["get", address, "--json"]);
    if (result.code !== 0) {
      if (!this.serverRunning()) throw new ShimError("server_not_running", "hc core is not running");
      return null;
    }
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw new ShimError("invalid_response", "hc printed non-JSON output");
    }
  }

  /**
   * Starts a program in a new terminal and returns at once.
   * @param {{ argv: string[], cwd: string, name?: string, parent?: string, labels: string[] }} options
   *   `argv`: program and arguments; a single element is a command line to hc.
   * @returns {HcTerminal}
   */
  start(options) {
    /** @param {boolean} withName */
    const build = (withName) => {
      // --json goes before `--`: anything after it belongs to the program.
      // --rm: a terminal whose program exited disappears instead of piling up.
      const args = ["run", "--json", "--bg", "--no-notify", "--rm"];
      if (options.parent) args.push("--parent", options.parent);
      else args.push("--no-parent");
      if (withName && options.name) args.push("--name", options.name);
      args.push("--cwd", options.cwd);
      for (const label of options.labels) args.push("--label", label);
      args.push("--", ...options.argv);
      return args;
    };
    /** @param {boolean} withName */
    const run = (withName) => {
      const result = this.gateway.run(build(withName));
      if (result.code !== 0) {
        if (!this.serverRunning()) throw new ShimError("server_not_running", "hc core is not running");
        throw failure("pane_create_failed", result);
      }
      try {
        return JSON.parse(result.stdout);
      } catch {
        throw new ShimError("invalid_response", "hc printed non-JSON output");
      }
    };
    try {
      return run(true);
    } catch (error) {
      // A name is cosmetic; a clash with a live terminal must not block a teammate.
      // Any other failure (timeout, bad output) may have created the terminal
      // already, so running again would leave a second one behind.
      const nameTaken = error instanceof ShimError && error.hcKind === "name_taken";
      if (!options.name || !nameTaken) throw error;
      return run(false);
    }
  }

  /**
   * @param {string} address
   * @param {string} text
   */
  send(address, text) {
    // `--` keeps text that starts with a dash from being read as an option:
    // without it `--help` prints usage, exits 0 and sends nothing.
    const result = this.gateway.run(["send", "--json", address, "--", text]);
    if (result.code !== 0) throw failure("send_failed", result);
  }

  /**
   * @param {string} address
   * @param {string} key
   */
  keys(address, key) {
    const result = this.gateway.run(["keys", "--json", address, "--", key]);
    if (result.code !== 0) throw failure("send_keys_failed", result);
  }

  /**
   * Ends and removes a terminal. Missing terminals are already closed.
   * @param {string} address
   */
  close(address) {
    this.gateway.run(["kill", address, "--json"]);
    for (let attempt = 0; attempt < 10; attempt++) {
      if (this.gateway.run(["rm", address, "--json"]).code === 0) return;
      if (this.get(address) === null) return;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
    throw new ShimError("pane_close_failed", `could not remove ${address}`);
  }
}
