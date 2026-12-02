import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { isOwnedSocket, reapOrphans, runTmuxCommand } from "../tmux-shim/commands.mjs";
import { HcClient, ShimError } from "../tmux-shim/hc.mjs";
import { passthrough, resolveRealTmux } from "../tmux-shim/real-tmux.mjs";
import { SessionStore } from "../tmux-shim/session-store.mjs";

const SHIM_DIR = fileURLToPath(new URL("../tmux-shim/", import.meta.url));

/** In-memory hc: enough of run / get / kill / rm for the tmux handlers. */
class FakeHc {
  terminals = new Map();
  calls = [];
  next = 1;

  run(args) {
    this.calls.push(args);
    const respond = (code, body = {}) => ({ code, stdout: JSON.stringify(body), stderr: "" });
    const command = args[0];
    if (command === "run") {
      const labels = {};
      args.forEach((arg, index) => {
        if (arg !== "--label") return;
        const [key, value] = args[index + 1].split("=");
        labels[key] = value;
      });
      const created = `t${this.next++}`;
      this.terminals.set(created, { labels, argv: args.slice(args.indexOf("--") + 1) });
      return respond(0, { address: created, cwd: "C:\\work" });
    }
    const address = args[1];
    if (command === "get") {
      const terminal = this.terminals.get(address);
      return terminal ? respond(0, { address, state: "live", labels: terminal.labels }) : respond(1);
    }
    if (command === "kill" || command === "rm") {
      return respond(this.terminals.delete(address) || command === "kill" ? 0 : 1);
    }
    return respond(0);
  }
}

/** hc that answers every call from a script. */
class ScriptedHc {
  calls = [];
  constructor(reply) {
    this.reply = reply;
  }
  run(args) {
    this.calls.push(args);
    return this.reply(args, this.calls.length);
  }
}

const fail = (kind) => ({ code: 1, stdout: "", stderr: JSON.stringify({ error: { kind, message: kind } }) });
const succeed = (body = {}) => ({ code: 0, stdout: JSON.stringify(body), stderr: "" });
const shimError = (code) => (error) => error instanceof ShimError && error.code === code;

let dir;
let hc;
let alive;
let context;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tmux-shim-"));
  hc = new FakeHc();
  alive = new Set([100, 200]);
  context = {
    hc: new HcClient(hc),
    store: new SessionStore(join(dir, "state")),
    env: { HC_TERMINAL_ID: "t99", HC_TMUX_SH: process.execPath },
    cwd: "C:\\work",
    isProcessAlive: (pid) => alive.has(pid),
  };
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const tmux = (socket, ...argv) => runTmuxCommand(context, socket, argv);

/** The call sequence Claude Code 2.1.333 issues for one teammate. */
function spawnTeammate(socket, title) {
  const first = tmux(socket, "has-session", "-t", "claude-swarm").code !== 0;
  const pane = (
    first
      ? tmux(socket, "new-session", "-d", "-s", "claude-swarm", "-n", "swarm-view", "-P", "-F", "#{pane_id}", "--", "cat")
      : tmux(socket, "split-window", "-d", "-t", "%1", "-h", "-P", "-F", "#{pane_id}", "--", "cat")
  ).stdout.trim();
  tmux(socket, "select-pane", "-t", pane, "-T", title);
  tmux(socket, "respawn-pane", "-k", "-t", pane, "--", "/bin/sh", "-c", `exec claude --agent-name ${title}`);
  return pane;
}

// ------------------------------------------------------------ tmux commands

test("only claude-swarm sockets are handled", () => {
  assert.equal(isOwnedSocket("claude-swarm-123"), true);
  assert.equal(isOwnedSocket("omc-team-x"), false);
  assert.equal(isOwnedSocket(undefined), false);
});

test("a teammate becomes an hc terminal under the leader", () => {
  assert.equal(spawnTeammate("claude-swarm-100", "Alpha"), "%1");
  assert.equal(spawnTeammate("claude-swarm-100", "beta"), "%2");

  assert.equal(tmux("claude-swarm-100", "list-panes", "-t", "x").stdout, "%1\n%2\n");
  assert.equal(tmux("claude-swarm-100", "list-windows", "-t", "x").stdout, "swarm-view\n");
  assert.equal(hc.terminals.size, 2);

  const run = hc.calls.find((call) => call[0] === "run");
  assert.deepEqual(run.slice(run.indexOf("--parent"), run.indexOf("--parent") + 2), ["--parent", "t99"]);
  assert.match(run[run.indexOf("--name") + 1], /^alpha-[0-9a-z]+$/);
  assert.ok(run.includes("tmux-shim-socket=claude-swarm-100"));
  // /bin/sh is replaced by a real shell; the script is passed on unchanged.
  assert.deepEqual(run.slice(run.indexOf("--") + 1), [process.execPath, "-c", "exec claude --agent-name Alpha"]);
});

test("without an hc terminal around it, a teammate gets no parent", () => {
  context.env = { HC_TMUX_SH: process.execPath };
  spawnTeammate("claude-swarm-100", "alpha");
  const run = hc.calls.find((call) => call[0] === "run");
  assert.ok(run.includes("--no-parent"));
  assert.ok(!run.includes("--parent"));
});

test("HC_TMUX_TAB=1 opens the teammate as a tab in the leader's space", () => {
  hc.terminals.set("t99", { labels: { "herdr.space": "s7" }, argv: [] });
  context.env = { ...context.env, HC_TMUX_TAB: "1" };
  spawnTeammate("claude-swarm-100", "alpha");
  assert.ok(hc.calls.find((call) => call[0] === "run").includes("herdr.space=s7"));
});

test("kill-pane ends the terminal and forgets the pane", () => {
  spawnTeammate("claude-swarm-100", "alpha");
  assert.equal(tmux("claude-swarm-100", "kill-pane", "-t", "%1").code, 0);
  assert.equal(hc.terminals.size, 0);
  assert.equal(tmux("claude-swarm-100", "list-panes").stdout, "");
});

test("sessions on different sockets do not share panes", () => {
  spawnTeammate("claude-swarm-100", "a");
  assert.equal(spawnTeammate("claude-swarm-200", "b"), "%1");
  tmux("claude-swarm-200", "kill-pane", "-t", "%1");
  assert.equal(tmux("claude-swarm-100", "list-panes").stdout, "%1\n");
  assert.equal(hc.terminals.size, 1);
});

test("styling and unknown commands succeed without touching hc", () => {
  const before = hc.calls.length;
  const styled = tmux("claude-swarm-100", "set-option", "-p", "-t", "%1", "pane-border-style", "fg=blue");
  assert.deepEqual([styled.code, styled.note], [0, "ignored"]);
  const unknown = tmux("claude-swarm-100", "some-future-command");
  assert.deepEqual([unknown.code, unknown.note], [0, "unhandled"]);
  assert.equal(hc.calls.length, before);
});

test("terminals of a dead leader are reaped, a live leader's are kept", () => {
  spawnTeammate("claude-swarm-100", "a");
  spawnTeammate("claude-swarm-200", "b");
  alive.delete(100);

  assert.deepEqual(reapOrphans(context, "claude-swarm-200"), ["claude-swarm-100"]);
  assert.equal(hc.terminals.size, 1);
  assert.deepEqual(context.store.sockets(), ["claude-swarm-200"]);
});

test("a pane whose address now belongs to someone else is not killed", () => {
  spawnTeammate("claude-swarm-100", "a");
  const [address] = [...hc.terminals.keys()];
  hc.terminals.get(address).labels["tmux-shim-socket"] = "claude-swarm-999";
  tmux("claude-swarm-100", "kill-pane", "-t", "%1");
  assert.equal(hc.terminals.has(address), true);
});

// --------------------------------------------------------------------- lock

test("a lock that cannot be created fails instead of spinning", () => {
  const store = new SessionStore(dir, { lockWaitMs: 300 });
  // A directory where the lock file belongs: creating the lock can never work.
  mkdirSync(join(dir, "claude-swarm-1.lock"));
  const started = Date.now();
  assert.throws(
    () => store.locked("claude-swarm-1", () => 1),
    (error) => error instanceof ShimError && ["lock_failed", "session_locked"].includes(error.code),
  );
  assert.ok(Date.now() - started < 5_000);
});

test("a live holder keeps its lock, however old the lock file is", () => {
  const store = new SessionStore(dir, { lockWaitMs: 200, unownedLockStaleMs: 0, isProcessAlive: () => true });
  const lock = join(dir, "claude-swarm-1.lock");
  writeFileSync(lock, "4242:other");
  assert.throws(() => store.locked("claude-swarm-1", () => 1), shimError("session_locked"));
  assert.equal(readFileSync(lock, "utf8"), "4242:other");
});

test("the lock of a dead holder is taken over", () => {
  const store = new SessionStore(dir, { isProcessAlive: () => false });
  writeFileSync(join(dir, "claude-swarm-1.lock"), "4242:other");
  assert.equal(store.locked("claude-swarm-1", () => "ran"), "ran");
  assert.equal(existsSync(join(dir, "claude-swarm-1.lock")), false);
});

test("release leaves a lock that now belongs to another process", () => {
  const store = new SessionStore(dir);
  const lock = join(dir, "claude-swarm-1.lock");
  store.locked("claude-swarm-1", () => writeFileSync(lock, "4242:other"));
  assert.equal(readFileSync(lock, "utf8"), "4242:other");
});

test("a written session is read back whole and leaves no temp file", () => {
  const store = new SessionStore(dir);
  const session = { next: 3, sessions: ["s"], windows: ["w"], panes: { "%1": { address: "t1" } } };
  store.write("claude-swarm-1", session);
  assert.deepEqual(store.read("claude-swarm-1"), session);
  assert.deepEqual(store.sockets(), ["claude-swarm-1"]);
});

// ---------------------------------------------------------------- real tmux

test("the shim's own directory is never searched for the real tmux", () => {
  const own = join(dir, "Shim");
  const real = join(dir, "real");
  mkdirSync(own);
  mkdirSync(real);
  writeFileSync(join(own, "tmux.exe"), "");
  writeFileSync(join(real, "tmux.exe"), "");
  // The same directory spelled differently, quoted, and with a dot segment.
  const path = [`"${own.toUpperCase()}"`, join(own, "."), real].join(";");
  assert.equal(resolveRealTmux({ PATH: path }, own)?.toLowerCase(), join(real, "tmux.exe").toLowerCase());
  assert.equal(resolveRealTmux({ PATH: own, HC_TMUX_REAL: join(own.toUpperCase(), "tmux.exe") }, own), null);
});

test("without a real tmux only `-V` is answered", () => {
  assert.deepEqual(passthrough(null, ["-V"], {}), { code: 0, stdout: "tmux 3.4\n", note: "no real tmux" });
  assert.equal(passthrough(null, ["list-sessions"], {}).code, 1);
});

test("a passthrough loop is cut off", () => {
  const output = passthrough(join(dir, "does-not-run.exe"), ["list-sessions"], { HC_TMUX_DEPTH: "8" });
  assert.deepEqual([output.code, output.note], [1, "passthrough loop"]);
});

// ----------------------------------------------------------------------- hc

const startOptions = { argv: ["cmd"], cwd: "C:\\work", name: "worker", labels: [] };

test("a taken name is retried once without the name", () => {
  const scripted = new ScriptedHc((args, call) => {
    if (args[0] !== "run") return succeed();
    return call === 1 ? fail("name_taken") : succeed({ address: "t5" });
  });
  assert.equal(new HcClient(scripted).start(startOptions).address, "t5");
  const runs = scripted.calls.filter((call) => call[0] === "run");
  assert.equal(runs.length, 2);
  assert.ok(runs[0].includes("--name"));
  assert.ok(!runs[1].includes("--name"));
});

test("any other failure is not retried, so no second terminal can appear", () => {
  const scripted = new ScriptedHc((args) => (args[0] === "run" ? fail("usage") : succeed()));
  assert.throws(() => new HcClient(scripted).start(startOptions), shimError("pane_create_failed"));
  assert.equal(scripted.calls.filter((call) => call[0] === "run").length, 1);
});

test("unparseable output of a started terminal is not retried either", () => {
  const scripted = new ScriptedHc(() => ({ code: 0, stdout: "not json", stderr: "" }));
  assert.throws(() => new HcClient(scripted).start(startOptions), shimError("invalid_response"));
  assert.equal(scripted.calls.length, 1);
});

test("text and keys that start with a dash are passed after `--`", () => {
  const scripted = new ScriptedHc(() => succeed());
  const client = new HcClient(scripted);
  client.send("t1", "--help");
  client.keys("t1", "-");
  assert.deepEqual(scripted.calls[0], ["send", "--json", "t1", "--", "--help"]);
  assert.deepEqual(scripted.calls[1], ["keys", "--json", "t1", "--", "-"]);
});

// ------------------------------------------------------------- tmux.cmd layer

/** Standard Windows argument quoting, as a non-shell spawn applies it. */
function quoteArg(arg) {
  if (arg !== "" && !/[\s"]/.test(arg)) return arg;
  return `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, "$1$1")}"`;
}

/** Runs a copy of tmux.cmd whose main.mjs only prints the arguments it got. */
function throughCmd(args) {
  const bin = join(dir, "cmd-layer");
  mkdirSync(bin, { recursive: true });
  copyFileSync(join(SHIM_DIR, "tmux.cmd"), join(bin, "tmux.cmd"));
  writeFileSync(join(bin, "main.mjs"), "process.stdout.write(JSON.stringify(process.argv.slice(2)));");
  const line = [join(bin, "tmux.cmd"), ...args].map(quoteArg).join(" ");
  const result = spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${line}"`], {
    encoding: "utf8",
    windowsVerbatimArguments: true,
  });
  return JSON.parse(result.stdout);
}

test("tmux.cmd passes a teammate start command through unchanged", { skip: process.platform !== "win32" }, () => {
  const script =
    "cd 'D:\\POC\\some repo' && exec env A=1 B='' NODE_EXTRA_CA_CERTS='C:\\Users\\me\\.certs\\ca.pem' " +
    "'C:\\Users\\me\\.local\\bin\\claude.exe' --agent-id a@session-1 --plugin-dir 'C:\\Users\\me\\.claude\\mods\\x' --model haiku";
  const args = ["-L", "claude-swarm-1", "respawn-pane", "-k", "-t", "%1", "--", "/bin/sh", "-c", script];
  assert.deepEqual(throughCmd(args), args);
  const style = ["-L", "claude-swarm-1", "set-option", "-p", "-t", "%1", "pane-border-format", "#[fg=blue,bold] #{pane_title} #[default]"];
  assert.deepEqual(throughCmd(style), style);
});
