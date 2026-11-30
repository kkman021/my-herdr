// Modified copy of Herdr's shipped `files` mod 0.1.18 (Apache License 2.0, see licenses/herdr-Apache-2.0.txt).
// Changes: openOverlay import, absolutePath(), openActions(), right-click on a row opens file-actions, asset paths under mods/my-files/;
// the preview moved to preview.js (Markdown rendered by default, local files editable, Ctrl+S saves), leave() asks before dropping unsaved edits;
// file type icons (icons.js), git status with ignored files (git-marks.js, own scan key), colored names, faded ignored rows.
// A lazy file browser for the focused pane's folder, with bounded previews.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, theme, settings, window, openOverlay } from "herdr";
import { FilePreview } from "./preview.js";
import { fileIcon, folderIcon } from "./icons.js";
import { norm, parseStatus, rowState, EMPTY } from "./git-marks.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
// The key is this mod's own: its scan lists what git ignores too (--ignored=matching), and
// Herdr's Changes panel, which shares "herdr.repoStatus.v2", would list those files as changes.
const scans = globalThis[Symbol.for("my-files.repoStatus.v1")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const PER_FOLDER = 500, TOTAL = 5000;

// Whether paths are compared as Windows paths: this computer, on Windows.
const windows = (on) => !on && window()?.platform === "windows";

// A row's absolute path in the platform's form; rows are "/"-separated and relative to root.
function absolutePath(root, path) {
  if (window()?.platform !== "windows") return `${root.replace(/\/+$/, "")}/${path}`;
  return `${root.replace(/[\\/]+$/, "")}\\${path.replace(/\//g, "\\")}`;
}

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.git = EMPTY;
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        // Unsaved edits stay with their folder and come back on the next visit.
        this.saved.set(this.context.key, { folders: this.folders, file: this.file, draft: this.preview?.keep() ?? null });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.git = EMPTY; this.gitBase = null; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx, saved.draft);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        // The repository's top folder and where the shown folder is in it, both as git writes them:
        // rows are matched to status paths through these, so the pane's own spelling of the folder
        // (backslashes, case, a junction, an 8.3 name) does not matter.
        const top = await exec("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        let git = EMPTY, gitBase = null;
        let covered = dirtyAtListing;
        const [root, prefix = ""] = top?.code === 0 ? top.stdout.split(/\r?\n/) : [];
        if (root) {
          gitBase = norm(prefix ? `${root}/${prefix}` : root, windows(on));
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) git = parseStatus(status.stdout, root, windows(on), TOTAL);
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.git = git; this.gitBase = gitBase; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Folds every open folder, as toggle() folds one: their listings go too and are read again on opening.
  collapseAll(cx) {
    for (const folder of this.folders) this.entries.delete(folder);
    this.folders = new Set();
    cx.notify();
  }

  show(path, cx, draft = null) {
    this.preview?.release(); this.preview = null; this.file = path; this.leaving = null;
    if (!path || !cx) return;
    const context = this.context, preview = new FilePreview({ root: this.root, on: this.on, path, draft });
    this.preview = preview;
    preview.load(cx, theme(), () => this.preview === preview && this.current(context));
  }

  // Goes to another file (or back to the tree: null), asking first when there are unsaved edits.
  leave(path, cx) {
    if (path === this.file) return;
    if (this.preview?.unsaved) this.leaving = { path };
    else this.show(path, cx);
    cx.notify();
  }

  // Asks what to do with unsaved edits before leaving the file.
  leaveBar(t) {
    const act = (id, label, fn) => div().id(id).px(8).h(22).flex().items_center().rounded(6).cursor_pointer().border_1().border_color(t.border)
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => { fn(cx); cx.notify(); }).child(label);
    return h_flex().flex_none().px(12).py(6).gap(8).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(div().flex_1().min_w(0).text_color(t.ansi3).child("有尚未儲存的變更"))
      .child(act("files-leave-discard", "放棄變更", cx => this.show(this.leaving.path, cx)))
      .child(act("files-leave-cancel", "取消", () => { this.leaving = null; }));
  }

  // Right-click menu (the file-actions mod) for one row; it decides which actions apply.
  openActions(path, dir) {
    if (!this.root) return;
    // Height for file-actions' two rows (31 px each, 5 px padding top and bottom, 1 px border).
    openOverlay({ mod: "file-actions", kind: "popup", width: 220, height: 73,
      props: { target: { path: absolutePath(this.root, path), dir, on: this.on ?? null } } });
  }

  // s: { base: the root in norm() form, win, dark, parent: the folder's name, ignored: a folder above is ignored }
  rows(prefix, depth, out, t, s) {
    if (out.length >= TOTAL || depth > 40) return out;
    const color = { conflict: t.ansi1, deleted: t.ansi1, modified: t.ansi3, added: t.ansi2, untracked: t.ansi2 };
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path);
      const state = rowState(this.git, `${s.base}/${norm(path, s.win)}`, entry.dir, s.ignored);
      const icon = entry.dir ? folderIcon(entry.name, s.parent, open, s.dark) : fileIcon(entry.name, s.parent, s.dark);
      const name = state.ignored ? t.dim : state.kind ? color[state.kind] : t.foreground;
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(el => el.bg(t.hover))
        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.leave(path, cx))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openActions(path, entry.dir); })
        .child(entry.dir ? svg(`mods/my-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(image(icon).size(16).flex_none().when(state.ignored, el => el.opacity(0.45)))
        .child(div().flex_1().min_w(0).truncate().text_color(name).child(entry.name))
        // A file says what happened to it; a folder only that something inside changed.
        .when(Boolean(state.letter), el => el.child(div().flex_none().text_size(11).text_color(name).child(state.letter)))
        .when(entry.dir && Boolean(state.kind), el => el.child(div().flex_none().text_size(10).text_color(name).child("●"))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t, { ...s, parent: entry.name, ignored: state.ignored });
    }
    return out;
  }

  // What rows() needs for this folder: whether the folder shown is itself inside an ignored one.
  rowSettings() {
    const win = windows(this.on), base = this.gitBase ?? norm(this.root ?? "", win);
    const ignored = [...this.git.ignored].some(p => base === p || base.startsWith(`${p}/`));
    return { base, win, dark: settings().dark !== false, parent: this.root?.split(/[\\/]/).pop() ?? null, ignored };
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    const t = theme();
    const preview = this.file ? this.preview : null;
    if (this.leaving && !preview?.unsaved) this.leaving = null; // Saved meanwhile: nothing to ask.
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      // Ctrl+S (Cmd+S on macOS) saves while the keyboard is in the editor.
      .on_key_down((e, cx) => {
        if (!preview || (e.keystroke !== "ctrl-s" && e.keystroke !== "cmd-s")) return;
        cx.stop_propagation();
        preview.save(cx);
        cx.notify();
      })
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => this.leave(null, cx)).child("←")))
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? ""))
        .when(!this.file && this.folders.size > 0, el => el.child(div().id("files-collapse").size(22).flex_none().flex().items_center().justify_center()
          .rounded(6).cursor_pointer().text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("全部折疊")
          .on_click((_e, cx) => this.collapseAll(cx)).child(svg("mods/my-files/collapse.svg").size(14))))
        .children(preview ? preview.controls(t) : []))
      .when(Boolean(preview?.conflict), el => el.child(preview.conflictBar(t)))
      .when(Boolean(this.leaving), el => el.child(this.leaveBar(t)))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t, this.rowSettings()))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(preview), el => el.child(preview.body(t, settings())));
  }
}
