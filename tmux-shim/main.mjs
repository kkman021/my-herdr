/**
 * tmux-compatible CLI for Claude Code agent teams, run through `tmux.cmd`.
 * With this directory first on PATH and `teammateMode` set to `tmux`,
 * teammates start in hc terminals under the leader instead of tmux panes.
 */
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isOwnedSocket, reapOrphans, runTmuxCommand } from "./commands.mjs";
import { HcClient, ShimError, createHcGateway } from "./hc.mjs";
import { isProcessAlive } from "./process.mjs";
import { passthrough, resolveRealTmux } from "./real-tmux.mjs";
import { SessionStore } from "./session-store.mjs";
import { trace } from "./trace.mjs";

/**
 * @param {string[]} argv
 * @returns {import("./commands.mjs").TmuxOutput}
 */
function main(argv) {
  const socket = argv[0] === "-L" && isOwnedSocket(argv[1]) ? argv[1] : undefined;
  /** @type {import("./commands.mjs").TmuxContext} */
  const context = {
    hc: new HcClient(createHcGateway()),
    store: new SessionStore(SessionStore.defaultDir()),
    env: process.env,
    cwd: process.cwd(),
    isProcessAlive,
  };
  /** @type {string[]} */
  let reaped = [];
  try {
    reaped = reapOrphans(context, socket);
  } catch {
    // cleanup of other sessions must never fail this call
  }
  const ownDir = dirname(fileURLToPath(import.meta.url));
  const output = socket
    ? runTmuxCommand(context, socket, argv.slice(2))
    : passthrough(resolveRealTmux(process.env, ownDir), argv, process.env);
  if (reaped.length === 0) return output;
  return { ...output, note: `${output.note ?? ""} reaped=${reaped.join(",")}`.trim() };
}

const started = Date.now();
const argv = process.argv.slice(2);
/** @type {import("./commands.mjs").TmuxOutput} */
let output;
try {
  output = main(argv);
} catch (error) {
  const code = error instanceof ShimError ? error.code : "shim_internal_error";
  const message = error instanceof Error ? error.message : String(error);
  output = { code: 1, stdout: "", stderr: `herdr-tmux-shim: ${code}: ${message}\n` };
}
// A caller that stops reading early (`tmux -V | head -1`) must not turn a
// finished command into a crash.
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});
if (output.stdout) process.stdout.write(output.stdout);
if (output.stderr) process.stderr.write(output.stderr);
process.exitCode = output.code;
trace(argv, output.code, started, output.note ?? output.stderr?.trim() ?? "");
