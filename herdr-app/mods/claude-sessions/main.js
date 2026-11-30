// Claude Code sessions of the focused terminal's project folder, newest first.
// Click: focus the agent already running it, else resume it in a new tab.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, focused, panes, spaces, theme, run, exec, hc, home, appHome, checking, window, layout } from "herdr";
import { readdir } from "fs/promises";

const LIMIT = 30;
const POLL_MS = 15000;

const join = (...parts) => parts.join("\\").replace(/[\\/]+/g, "\\");
const projectsDir = () => join(home(), ".claude", "projects");
// Claude Code names a project folder after its path, every non-alphanumeric character as "-".
const projectKey = (path) => path.replace(/[^A-Za-z0-9]/g, "-");

// The folder and its parents, nearest first, up to the drive root or "/".
function ancestors(path) {
  const out = [];
  let p = path.replace(/[\\/]+$/, "");
  for (let i = 0; i < 32 && p; i++) {
    out.push(/^[A-Za-z]:$/.test(p) ? p + "\\" : p);
    const cut = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    if (cut <= 0 || /^[A-Za-z]:$/.test(p)) break;
    p = p.slice(0, cut);
  }
  return out;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Same status-glyph strip as the agents list ("✳ Title" -> "Title").
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

const oneLine = (s) => (s ?? "").replace(/\s+/g, " ").trim();
const stripAnsi = (s) => (s ?? "").replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");

export default class ClaudeSessions extends View {
  init(_props, cx) {
    this.sessions = [];
    this.details = new Map(); // id -> { stamp, title, prompt, cwd, branch, prompts }
    this.folder = null; // the folder the list belongs to
    this.project = null; // its ~/.claude/projects entry, or null
    this.terminal = null; // the focused terminal the folder came from
    this.error = null;
    this.busy = false;
    this.again = false;
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible) this.refresh(cx);
    });
    this.refresh(cx);
  }

  // The folder Claude Code runs in: the focused terminal's foreground program's, which the
  // pane's cwd isn't (that one is the shell's), else the pane's, else the space's.
  async folderOf(term) {
    if (term) {
      try {
        const r = await hc(["get", term]);
        const info = JSON.parse(r.stdout);
        if (info?.foreground?.cwd) return info.foreground.cwd;
        if (info?.cwd) return info.cwd;
      } catch { /* terminal gone or on another machine: fall back */ }
    }
    const pane = panes().find((p) => p.focused);
    if (pane?.cwd) return pane.cwd;
    const f = focused();
    return spaces().find((s) => s.id === f?.space)?.folder ?? null;
  }

  refresh(cx) {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const f = focused();
        const space = spaces().find((s) => s.id === f?.space);
        this.terminal = f?.terminal ?? null;
        if (space?.machine) {
          this.folder = null;
          this.project = null;
          this.sessions = [];
          this.error = `Space on ${space.machine}: only this computer's sessions are listed.`;
          return;
        }
        const folder = await this.folderOf(this.terminal);
        const names = new Set(await readdir(projectsDir()).catch(() => []));
        const hit = folder ? ancestors(folder).find((p) => names.has(projectKey(p))) : null;
        this.folder = hit ?? folder;
        this.project = hit ? projectKey(hit) : null;
        this.error = null;
        if (!this.project) { this.sessions = []; return; }

        const known = [...this.details].map(([id, d]) => `${id}=${d.stamp}`).join(",");
        const script = join(appHome(), "mods", "claude-sessions", "scan.ps1");
        const r = await exec("pwsh", ["-NoProfile", "-NonInteractive", "-File", script, "-Dir", join(projectsDir(), this.project), "-Limit", String(LIMIT), ...(known ? ["-Known", known] : [])], { timeout: 60000 });
        // stderr is in the console code page with ANSI colors: show only that the scan failed.
        if (r.code !== 0) throw new Error(oneLine(stripAnsi(r.stderr)).slice(0, 200) || `scan exited ${r.code}`);
        const parsed = JSON.parse(r.stdout || "[]");
        if (parsed && !Array.isArray(parsed) && parsed.error) throw new Error(oneLine(parsed.error));
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        for (const s of rows) {
          if (!s.cached) this.details.set(s.id, { stamp: s.stamp, title: s.title, prompt: s.prompt, cwd: s.cwd, branch: s.branch, prompts: s.prompts });
        }
        // Sessions without a typed prompt (hooks only, an empty start) say nothing.
        this.sessions = rows
          .map((s) => ({ id: s.id, modified: s.modified, ...this.details.get(s.id) }))
          .filter((s) => s.prompt || s.title);
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
        if (this.again) { this.again = false; this.refresh(cx); }
      }
    });
  }

  // Claude Code titles its terminal with the session's title.
  running(s, live) {
    if (!s.title) return null;
    return live.find((a) => clean(a.title) === s.title) ?? null;
  }

  open(s, agent) {
    if (agent) { run("pane.focus", { pane: agent.pane }); return; }
    const name = oneLine(s.title || s.prompt).slice(0, 40);
    run("tab.new", { name, folder: s.cwd || this.folder, argv: ["claude", "--resume", s.id] });
  }

  status(t, agent) {
    if (!agent) return null;
    if (agent.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (agent.status === "blocked") return div().size(7).mx(3).flex_none().rounded(4).bg(t.blocked);
    return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  }

  row(t, s, live, now) {
    const agent = this.running(s, live);
    const label = oneLine(s.title || s.prompt) || s.id;
    const tip = [s.title ? oneLine(s.prompt) : null, `${s.prompts ?? 0} prompts${s.branch && s.branch !== "HEAD" ? ` · ${s.branch}` : ""}`, s.id]
      .filter(Boolean).join("\n");
    return h_flex()
      .id(`cs-${s.id}`)
      .px(8)
      .h(30)
      .flex_none()
      .rounded(8)
      .items_center()
      .gap(9)
      .when(Boolean(agent?.focused), (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((el) => el.bg(t.hover))
      .tooltip(tip)
      .on_click(() => this.open(s, agent))
      .child(div().flex_1().min_w(0).truncate().text_color(agent ? t.foreground : t.muted).child(label))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - s.modified)))
      .when(Boolean(agent), (el) => el.child(this.status(t, agent)));
  }

  render(cx) {
    const t = theme();
    if (narrow()) return div().size_full().bg(t.chrome);
    // A focus move to another terminal names another folder.
    const term = focused()?.terminal ?? null;
    if (!checking() && term && term !== this.terminal) {
      this.terminal = term;
      this.refresh(cx);
    }
    const live = agents().filter((a) => a.program?.key === "claude" || a.app === "claude-code");
    const now = Date.now();
    const where = this.folder ? this.folder.split(/[\\/]/).filter(Boolean).at(-1) : null;
    const note = this.error
      ?? (!this.folder ? "No folder in focus." : !this.project ? `No Claude Code sessions for ${this.folder}.` : this.sessions.length ? null : "No sessions yet.");

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .child(
        h_flex()
          .px(16)
          .h(41)
          .pt(14)
          .pb(5)
          .gap(6)
          .flex_none()
          .items_center()
          .child(div().flex_none().text_size(11.5).font_medium().text_color(t.dim).child("Claude Sessions"))
          .when(Boolean(where), (el) => el.child(div().id("cs-where").flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(this.folder).child(`· ${where}`)))
          .when(!where, (el) => el.child(div().flex_1()))
          .child(
            div()
              .id("cs-refresh")
              .flex_none()
              .text_size(12)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((el) => el.text_color(t.foreground))
              .tooltip(this.busy ? "Reading sessions" : "Refresh")
              .on_click((_e, cx) => this.refresh(cx))
              .child(this.busy ? div().child("…") : div().child("↻")),
          ),
      )
      .when(Boolean(note), (el) => el.child(div().px(16).pb(6).text_size(12).text_color(t.dim).child(note)))
      .child(
        v_flex()
          .id("cs-list")
          .flex_1()
          .min_h(0)
          .px(8)
          .overflow_y_scrollbar()
          .children(this.sessions.map((s) => this.row(t, s, live, now))),
      );
  }
}
