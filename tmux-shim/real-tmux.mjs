import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

const DEPTH_KEY = "HC_TMUX_DEPTH";
/**
 * A second copy of this shim that looks like a real tmux would hand the call
 * back and forth without end. Legitimate nesting (a Claude session inside a
 * tmux pane that was itself started through the shim) stays far below this.
 */
const MAX_DEPTH = 8;

/**
 * One spelling per path: resolves links, junctions, 8.3 names and case.
 * @param {string} path
 */
function identity(path) {
  try {
    return realpathSync.native(path).toLowerCase();
  } catch {
    return path.toLowerCase();
  }
}

/**
 * The real tmux (psmux on Windows) that every call outside the teammate
 * sockets is handed to, so manual tmux use and other tools keep working.
 * Only `tmux.exe` counts: a `.cmd` cannot be started without a shell.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} ownDir directory this shim runs from, never searched
 * @returns {string | null}
 */
export function resolveRealTmux(env, ownDir) {
  const own = identity(ownDir);
  /** @param {string} file */
  const usable = (file) => existsSync(file) && identity(join(file, "..")) !== own;
  const pinned = env.HC_TMUX_REAL?.trim();
  if (pinned && isAbsolute(pinned) && usable(pinned)) return pinned;
  for (const entry of (env.PATH ?? env.Path ?? "").split(delimiter)) {
    const dir = entry.trim().replace(/^"(.*)"$/, "$1");
    if (!dir) continue;
    const candidate = join(dir, "tmux.exe");
    if (usable(candidate)) return candidate;
  }
  return null;
}

/**
 * Runs the real tmux on this process's own terminal and returns its exit code.
 * @param {string | null} realTmux
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} env
 * @returns {import("./commands.mjs").TmuxOutput}
 */
export function passthrough(realTmux, argv, env) {
  if (!realTmux) {
    // Claude Code only needs `tmux -V` to succeed to accept tmux as present.
    if (argv[0] === "-V") return { code: 0, stdout: "tmux 3.4\n", note: "no real tmux" };
    return {
      code: 1,
      stdout: "",
      stderr: "herdr-tmux-shim: no real tmux found for this command\n",
      note: "no real tmux",
    };
  }
  const depth = Number.parseInt(env[DEPTH_KEY] ?? "0", 10) || 0;
  if (depth >= MAX_DEPTH) {
    return {
      code: 1,
      stdout: "",
      stderr: `herdr-tmux-shim: ${realTmux} keeps calling this shim back; set HC_TMUX_REAL to the real tmux\n`,
      note: "passthrough loop",
    };
  }
  const result = spawnSync(realTmux, argv, {
    stdio: "inherit",
    windowsHide: true,
    env: { ...env, [DEPTH_KEY]: String(depth + 1) },
  });
  return { code: result.status ?? 1, stdout: "", note: "passthrough" };
}
