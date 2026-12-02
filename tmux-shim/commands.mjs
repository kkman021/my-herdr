import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { ShimError } from "./hc.mjs";
import { SHIM_LABEL, resolveLeaderPlacement, sanitize } from "./placement.mjs";

const SOCKET_LABEL_KEY = "tmux-shim-socket";

/**
 * @typedef {import("./session-store.mjs").TmuxPane} TmuxPane
 * @typedef {import("./session-store.mjs").TmuxSession} TmuxSession
 * @typedef {{ code: number, stdout: string, stderr?: string, note?: string }} TmuxOutput
 *   `note` goes to the trace only.
 * @typedef {{ hc: import("./hc.mjs").HcClient, store: import("./session-store.mjs").SessionStore,
 *   env: NodeJS.ProcessEnv, cwd: string, isProcessAlive(pid: number): boolean }} TmuxContext
 * @typedef {{ context: TmuxContext, socket: string, session: TmuxSession, args: string[],
 *   target: string | undefined, pane: TmuxPane | undefined }} Invocation
 */

/**
 * Claude Code puts its teammates on `-L claude-swarm-<leader pid>`.
 * @param {string | undefined} socket
 */
export function isOwnedSocket(socket) {
  return /^claude-swarm(-\d+)?$/.test(socket ?? "");
}

/** @param {string} socket */
function leaderPidOf(socket) {
  const match = /^claude-swarm-(\d+)$/.exec(socket);
  return match ? Number(match[1]) : null;
}

/**
 * Claude Code starts a teammate with `/bin/sh -c '<POSIX script>'`. Windows
 * has no /bin/sh, so the shell that ships with Git runs it.
 * @param {NodeJS.ProcessEnv} env
 */
export function resolvePosixShell(env) {
  const candidates = [
    env.HC_TMUX_SH?.trim() ?? "",
    env.EXEPATH ? join(env.EXEPATH, "sh.exe") : "",
    join(env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "sh.exe"),
    ...(env.PATH ?? env.Path ?? "")
      .split(delimiter)
      .filter(Boolean)
      .map((dir) => join(dir, "sh.exe")),
  ];
  const shell = candidates.find((path) => path && existsSync(path));
  if (!shell) {
    throw new ShimError(
      "posix_shell_missing",
      "no sh.exe found; install Git for Windows or set HC_TMUX_SH",
    );
  }
  return shell;
}

/**
 * @param {string[]} args
 * @param {string} flag
 */
function option(args, flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

/**
 * @param {string} [stdout]
 * @param {string} [note]
 * @returns {TmuxOutput}
 */
const ok = (stdout = "", note) => ({ code: 0, stdout, note });

/**
 * @param {string | undefined} target
 * @returns {TmuxOutput}
 */
const missingPane = (target) => ({
  code: 1,
  stdout: "",
  stderr: `can't find pane: ${target ?? ""}\n`,
});

/**
 * Ends a pane's terminal, but only one this socket really created.
 * @param {TmuxContext} context
 * @param {string} socket
 * @param {TmuxPane} pane
 */
function closePane(context, socket, pane) {
  const address = pane.address;
  if (!address) return;
  const terminal = context.hc.get(address);
  if (terminal && terminal.labels?.[SOCKET_LABEL_KEY] === socket) {
    context.hc.close(address);
  }
  pane.address = undefined;
}

/**
 * @param {TmuxSession} session
 * @param {string[]} args
 */
function allocatePane(session, args) {
  const id = `%${session.next++}`;
  session.panes[id] = {};
  const window = option(args, "-n");
  if (window && !session.windows.includes(window)) session.windows.push(window);
  return ok(args.includes("-P") ? `${id}\n` : "");
}

/** Styling and layout have no meaning for hc terminals. */
const IGNORED = new Set([
  "set-option",
  "set",
  "show-options",
  "show",
  "select-layout",
  "resize-pane",
  "set-window-option",
]);

/** @type {Record<string, (invocation: Invocation) => TmuxOutput>} */
const handlers = {
  "has-session": ({ session, target }) => ({
    code: target && session.sessions.includes(target) ? 0 : 1,
    stdout: "",
  }),

  "new-session": ({ session, args }) => {
    const name = option(args, "-s") ?? "default";
    if (!session.sessions.includes(name)) session.sessions.push(name);
    return allocatePane(session, args);
  },

  "new-window": ({ session, args }) => allocatePane(session, args),

  "split-window": ({ session, args }) => allocatePane(session, args),

  "list-panes": ({ session }) =>
    ok(
      Object.keys(session.panes)
        .map((id) => `${id}\n`)
        .join(""),
    ),

  "list-windows": ({ session }) => ok(session.windows.map((name) => `${name}\n`).join("")),

  "select-pane": ({ args, pane }) => {
    const title = option(args, "-T");
    if (pane && title) pane.title = title;
    return ok();
  },

  // The placeholder pane (`cat`) becomes real here: this call carries the
  // teammate's start command.
  "respawn-pane": ({ context, socket, args, target, pane }) => {
    if (!pane) return missingPane(target);
    const separator = args.indexOf("--");
    const program = separator >= 0 ? args.slice(separator + 1) : [];
    if (program.length === 0) {
      throw new ShimError("invalid_arguments", "respawn-pane needs `-- <program>`");
    }
    closePane(context, socket, pane);
    if (program[0] === "/bin/sh" || program[0] === "sh") {
      program[0] = resolvePosixShell(context.env);
    }
    const placement = resolveLeaderPlacement(context.hc, context.env);
    const name = sanitize(pane.title ?? "", 20) || "teammate";
    const created = context.hc.start({
      argv: program,
      cwd: context.cwd,
      name: `${name}-${Math.floor(Math.random() * 46656).toString(36)}`,
      parent: placement.parent,
      labels: [SHIM_LABEL, `${SOCKET_LABEL_KEY}=${socket}`, ...placement.labels],
    });
    pane.address = created.address;
    return ok("", `started ${created.address}`);
  },

  "send-keys": ({ context, args, target, pane }) => {
    if (!pane?.address) return missingPane(target);
    const keys = args.filter(
      (arg, index) => arg !== "-t" && args[index - 1] !== "-t" && arg !== "-l",
    );
    const enter = keys[keys.length - 1] === "Enter";
    const text = (enter ? keys.slice(0, -1) : keys).join(" ");
    if (text) context.hc.send(pane.address, text);
    else if (enter) context.hc.keys(pane.address, "enter");
    return ok();
  },

  "kill-pane": ({ context, socket, session, target, pane }) => {
    if (pane && target) {
      closePane(context, socket, pane);
      delete session.panes[target];
    }
    return ok();
  },
};

/**
 * @param {TmuxContext} context
 * @param {string} socket
 * @param {TmuxSession} session
 */
function killSession(context, socket, session) {
  for (const pane of Object.values(session.panes)) closePane(context, socket, pane);
  context.store.remove(socket);
  return ok();
}

/**
 * Answers one tmux command addressed to a Claude Code teammate socket.
 * @param {TmuxContext} context
 * @param {string} socket
 * @param {string[]} argv
 * @returns {TmuxOutput}
 */
export function runTmuxCommand(context, socket, argv) {
  const [command = "", ...args] = argv;
  return context.store.locked(socket, () => {
    const session = context.store.read(socket);
    if (command === "kill-session" || command === "kill-server") {
      return killSession(context, socket, session);
    }
    if (IGNORED.has(command)) return ok("", "ignored");
    const handler = handlers[command];
    // An unknown command is answered with success so a new cosmetic call in a
    // later Claude Code release does not break teammates; the trace shows it.
    if (!handler) return ok("", "unhandled");
    const target = option(args, "-t");
    const output = handler({
      context,
      socket,
      session,
      args,
      target,
      pane: target ? session.panes[target] : undefined,
    });
    context.store.write(socket, session);
    return output;
  });
}

/**
 * A leader that is killed never sends kill-pane, and its teammates stay alive
 * as long as the leader's terminal does. The socket name carries the leader's
 * pid, so any later call can find sockets whose leader is gone and end their
 * terminals.
 * @param {TmuxContext} context
 * @param {string} [currentSocket]
 */
export function reapOrphans(context, currentSocket) {
  /** @type {string[]} */
  const reaped = [];
  for (const socket of context.store.sockets()) {
    if (socket === currentSocket || !isOwnedSocket(socket)) continue;
    const pid = leaderPidOf(socket);
    if (pid === null || context.isProcessAlive(pid)) continue;
    try {
      context.store.locked(socket, () =>
        killSession(context, socket, context.store.read(socket)),
      );
      reaped.push(socket);
    } catch {
      // best effort: the record stays and the next call tries again
    }
  }
  return reaped;
}
