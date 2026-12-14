# Local setup notes

## Source of truth (2026-11-30)

- The files of this setup that are not Herdr's (this file, `settings.json`, `layouts/my-layout.json`,
  `mods/ado`, `mods/claude-sessions`, `mods/file-actions`, `mods/my-files`, `mods/my-tabs`) are kept in
  a local clone of https://github.com/kkman021/my-herdr, folder `herdr-app/`. The clone's path on this
  machine is `$source` in `.my-herdr-deployed.json` (hidden, in this folder; written by every deploy).
- Edit them there and deploy with `scripts/deploy.ps1`; a change made here is refused by the next deploy
  until it is brought back with `scripts/pull.ps1` (or overwritten with `-Force`). That repository's
  `CLAUDE.md` and project skill `herdr-extension` describe what to read, how to build, test and deploy.
- `.my-herdr-deployed.json` also records the hash of each deployed file, which is how the scripts notice
  changes made here.

## Files panel right-click menu (2026-11-28)

- Layout `my-layout` (clone of `main`) shows `my-files` (clone of `files`) in the right panel stack `panel-body`.
- `my-files` opens the `file-actions` mod as a pointer popup on right-click of a row,
  with props `{ target: { path, dir, on } }` (absolute path in the platform's form).
- `file-actions/actions.js` holds the action list; add an action by appending an entry
  (`id`, `label(target)`, `available(target)`, `run(target)`).
- `file-actions/explorer.js`: `explorer.exe` exits 1 even on success; `/select,` and the path
  must be separate arguments (joined, Explorer ignores the path and opens Documents).
- Remote spaces (`target.on` set) get no Explorer action.
- Backup taken before these changes: `~/.config/herdr-app-backups/20261128-102904/`.
- When Herdr updates `files`, re-apply the changes in `my-files/main.js`: the `openOverlay`
  import, `absolutePath()`, `openActions()`, the row's `.on_mouse_down("right", ...)`, the
  `mods/my-files/` asset paths, the preview changes below, and the Apache-2.0 modification
  notice at the top.

## Files panel: VS Code, Markdown preview, editing (2026-11-30)

- `file-actions/vscode.js` adds "以 VS Code 開啟" (local Windows only, files and folders).
  `exec("code")` cannot work: `code` on PATH is `bin\code.cmd` and exec only looks up `.exe` for
  a bare name. It finds `Code.exe` one folder above `code.cmd` (PowerShell `Get-Command`, then
  `%LOCALAPPDATA%\Programs\Microsoft VS Code`, `%ProgramFiles%\Microsoft VS Code`) and starts it
  detached with `Start-Process`, all in one `powershell` call with the path as the script's
  argument: with no VS Code running, `Code.exe` itself never exits and a direct `exec` would hang
  until its timeout. Inside `-Command` use `[char]34`, not a literal `"` (Windows PowerShell's
  command-line parsing takes it). The popup height in `my-files` `openActions()` is 73 for two rows
  (31 px a row + 11); change it with the number of actions.
- `my-files` preview: the old inline `show()` (readonly `EditorState`) is now `preview.js`
  `FilePreview`; `edit.js` holds the pure rules (tested in `tests/my-files-edit.test.mjs`).
  In `main.js`: `show(path, cx, draft)` makes a `FilePreview`, `leave()` / `leaveBar()` ask before
  dropping unsaved edits (row click and ←), `refresh()` keeps `preview.keep()` (unsaved text +
  base) in `saved` per folder and restores it, `render()` has the Ctrl+S `on_key_down`
  (`keystroke` "ctrl-s" or "cmd-s"), the header gets `preview.controls()`, then
  `preview.conflictBar()`, `leaveBar()` and `preview.body()`.
- Markdown (`md`, `markdown`, `mdx`) opens rendered (`TextView.markdown` of the editor's current
  value), toggled with 原始碼 / 預覽. Save is `writeTextFile(path, text, base)`; on refusal it
  re-reads: changed on disk → 重新載入 / 覆寫 (overwrite passes the disk text as `expected`).
  The file's line ending (CRLF if it had any) is re-applied on save, since the editor may hand
  back LF only; dirty compares with line endings ignored, so a mixed-ending file is not dirty on
  open (saving an edit makes it all CRLF). Read-only: remote spaces (`writeTextFile` is this
  computer only) and files over 400,000 characters (shown cut); 重新載入 recomputes this, and
  `save()` refuses a cut file as a backstop.
- Drafts: `FilePreview.unsaved` is dirty edits or a draft not yet shown; `keep()` hands either
  back. A draft whose file is gone opens with `base = null` (Save recreates the file, `expected`
  null); one whose file became binary or too large is kept, not shown.
- Ctrl+S is handled in the panel's `on_key_down`, not `keys.json` (not tracked in this repo).

## Files panel: file type icons, git status (2026-11-30)

- `my-files/icons.js` + `icons/` (Material Icon Theme subset, MIT; `icons.js` adapted from
  herdr-powertools file-explorer, Apache-2.0). `icons/` is generated: edit `KEEP` in
  `scripts/icons.mjs` and rerun it against herdr-powertools'
  `packages/file-explorer/mods/file-explorer/icons`; never hand-edit `icons/map.js`. Rows draw
  `image(icon)` (full color), not `svg()` (tinted). `file.svg` / `folder.svg` were removed.
- Git: `repoStatus()` now runs with `--ignored=matching` under its own cache key
  `my-files.repoStatus.v1`. The shipped `files` and `changes` share `herdr.repoStatus.v2`; reusing
  it would put ignored files into the Changes panel. `git-marks.js` parses the output
  (`parseStatus`, `rowState`); rows are matched via `git rev-parse --show-toplevel --show-prefix`
  (`this.gitBase`), not the pane's folder text: git writes long names and "/" where the pane can
  have backslashes, other case or an 8.3 name (tests hit `MING~1.YAN`). Windows paths compare
  lower-cased (`norm(path, windows)`).
- Colors: modified ansi3, added/untracked ansi2, deleted/conflict ansi1, ignored `t.dim` + icon
  opacity 0.45 (inherited below an ignored folder; the shown folder itself inside an ignored one
  is checked in `rowSettings()`). Folders take their most pressing child's color and a `●`.
- When Herdr updates `files`, re-apply these too: the scan key and `--ignored=matching`, the
  `--show-prefix` / `gitBase` block in `refresh()`, `rows(…, s)` / `rowSettings()`, and the
  header's collapse-all button (`files-collapse`, `collapseAll()`, `collapse.svg`, Lucide
  `chevrons-down-up`; shown only in the tree with a folder open).

## Azure DevOps panels (2026-11-28)

- `mods/ado` (own mod, not a clone) draws two panels picked by layout props:
  `{ "view": "work-items" }` and `{ "view": "pull-requests" }`. In `my-layout` they are the
  `ado-work-items` / `ado-pull-requests` children of the `panel-body` stack.
- `my-tabs` (clone of `tabs`) adds the "Work Items" and "PRs" buttons and appends both ids to the
  `enabled` list so per-space panel restore works. When Herdr updates `tabs`, re-apply those lines
  (and the two-line Apache-2.0 modification notice at the top of `main.js`).
- Config is the ado-tasks Claude Code plugin's, per repository: `.claude/ado.json`
  (`projectUrl`, `patEnv`) and `.claude/settings.local.json` `env[patEnv]` (the PAT). The panel
  follows the focused pane's folder and walks up to 16 parents (stopping at a drive root, a UNC
  share root or `/`) to find `.claude/ado.json`.
- PAT host trust (`trust.js`): `dev.azure.com` and `*.visualstudio.com` are trusted; any other
  https host needs one "Allow" click (kept in the mod's `localStorage` as `ado.trustedHosts`);
  http hosts are refused, since Basic auth would go in cleartext.
- Files: `model.js` pure transforms (ported from the plugin's `hooks/ado.ts` and `tree.ts`),
  `client.js` read-only REST, `config.js`, `trust.js`, `location.js`, `actions.js` (browser via
  `cx.open_url`, Claude Go new tab), `go.js` (Claude Go button and result line), `ui.js`, `work-items.js`,
  `pull-requests.js`, `main.js`.
- Claude Go (2026-11-30) opens a new tab instead of typing into an existing agent:
  `run("tab.new", { name, folder: config.root, argv: ["claude"], task: prompt, focus: false })`
  (`actions.js` `openGoTab`). Tab names: `#<id> <Type>` (work item), `!<id> PR`. The tab goes last
  in the shown space and focus stays put (verified 2026-11-30). One click opens it, no confirm
  step (the person's choice; the skill starts at once and may comment without asking).
  `run()` returns null: no terminal id, so the result line only says the tab was opened.
  Previous `hc send --if idle` version: `~/.config/herdr-app-backups/20261130-133325-ado-claude-go/`.
- Work item filters are kept per project in the mod's `localStorage`.
- Work Items tree and pins (2026-12-01):
  - Each row with children starts with a chevron (`chevron-down` / `chevron-right`) that folds
    it; its type reads `Story (N)`, N = children drawn under it (`buildTree` `childCount`; a
    leaf shows no count). The title row's `actions` (a `frame` option in `ui.js`) hold expand
    all / collapse all (`expand-all.svg`, `collapse-all.svg`); collapse all folds
    `parentIdsOf(tasks, ancestors)`. Folded ids: `localStorage` `ado.workitems.collapsed:<project>`
    (newest 500 kept).
  - Pins: `ado.workitems.pins:<project>` (ids in pin order). The pinned rows are fetched by id
    whatever the filters (`client.getTaskRows`: `workitemsbatch` with `errorPolicy: "omit"`, so a
    deleted or unreadable id is left out instead of failing the batch; verified live 2026-12-01)
    and drawn flat in the `frame` `top` area (own scroll, at most 220px) above the tree. Pinned
    rows stay in the tree too (yellow pin). Pin / Unpin: the pin on a row, the pin-off on a
    pinned row, or the Pin button in the detail view.
  - Icons `chevron-*.svg`, `collapse-all.svg` (Lucide `chevrons-down-up`), `expand-all.svg`
    (Lucide `chevrons-up-down`), `pin.svg`, `pin-off.svg` (copied from Herdr's shipped
    `workspace-chrome`) are listed in `licenses/THIRD-PARTY-NOTICES.md`.
- Setup without Claude Code (`setup.js` writes, `setup-form.js` UI), same files and text as the
  plugin's `/ado-tasks` setup: step 1 writes `.claude/ado.json` at the git top folder (or rewrites
  a broken one where it is) and adds `.claude/settings.local.json` to `.gitignore`; step 2 checks
  the PAT with `_apis/connectionData` (trusted hosts only), ensures `.gitignore` first, then merges
  `env[patEnv]` into `.claude/settings.local.json`. Local machine only (`writeTextFile` is "here
  only"). Saving bumps `shared("ado.configVersion")`, so both panels re-read the config.
- `writeTextFile` (verified 2026-11-28): creates missing parent folders; `expected: null` only
  creates (refuses an existing file); otherwise `expected` must equal the current text.
- Write `mod.json` before `main.js` in a new mod folder: a folder seen without `mod.json` is
  placed with the default (a 320px block added to the shown layout's root).

## Claude Sessions panel (2026-11-30)

- `mods/claude-sessions` (own mod) lists the Claude Code sessions of the focused terminal's
  project, newest first (30). In `my-layout` it is the `claude-sessions` block after `agents`, fixed at `px: 136` (header 41 + 3 rows of 30 + border)
  in `sidebar-lists`.
- Folder: `hc get <focused terminal>` `foreground.cwd` (the pane's `cwd` is the shell's, not
  Claude's), else that terminal's `cwd` from the same `hc get`, else the focused pane's cwd, else the
  space folder; then the nearest ancestor that has a
  `~/.claude/projects/<key>` folder (key: every non-alphanumeric character as `-`).
  Remote spaces are not listed.
- `scan.ps1` (pwsh, `-Known` is ONE comma-separated string: under `-File` a `[string[]]` takes only the first argument; errors return as `{error}` JSON in UTF-8 since stderr is cp950 + ANSI) reads the `.jsonl` files with `FileShare.ReadWrite` (Claude keeps them open):
  title = last `custom-title` else last `ai-title`, prompt = first user string message that is
  not `isMeta` and does not start with `<`. Unchanged files (`<id>=<mtime ticks>` passed as
  `-Known`) are skipped; the mod keeps their details in memory.
- Running match: a Claude agent whose cleaned terminal title equals the session title. Click focuses
  that pane, else `tab.new {folder: session cwd, argv: ["claude","--resume",id]}`.
- Refresh: every 15 s while the window is visible, on focus moving to another terminal, and the ↻ button.

## Mail Tracking panel (2026-12-14)

- `mods/mail-tracking` (own mod) shows a tracking folder written by the MailHandle repository's
  `mail-trace` skill: `index.json` (cards), `items/<id>.json` (detail, events), `bodies/<id>/*.md`
  (mail text with a `---` front matter). Read only; the format's rules live in that repository's
  `Tracking/check.py`.
- The folder is picked in the panel (⚙ → settings page, `pickFolder`) and kept in the mod's
  `localStorage` as `mail-tracking.folder`; `props.folder` on the layout block is the fallback.
  `my-layout` passes no props (a machine path does not belong in the shared layout). No folder:
  the settings page shows instead of the list. Changing folder cancels the old `watchFolder`
  (`this.watching`) and the watch loop stops when `this.folder` changes.
- `FORMAT.md` (the folder format, field by field, as the panel uses it) and `example/` (a fictional
  folder in that format) ship in the mod folder; the settings page renders FORMAT.md from
  `appHome()/mods/mail-tracking/` and offers `example/` as a folder. When the panel starts reading a
  new field, document it in FORMAT.md and use it in `example/`; the example test checks FORMAT.md's
  checklist against `example/`.
- `my-tabs` has the Mail button (`mods/mail-tracking/mail.svg`, Lucide `mail`) and `mail-tracking`
  in `enabled`. When Herdr updates `tabs`, re-apply it with the Work Items / PRs lines.
- Files: `model.js` pure rules (tested in `tests/mail-tracking-model.test.mjs`): `inside()` refuses
  an event `body` that is absolute or contains `..`; `sortItems` order is active, waiting me / them /
  none, priority, nearest due, newest event; closed by `closed.on` newest first. `ui.js` frame and
  chips, `main.js` the three views (list → detail → mail text via `TextView.markdown`).
- Refresh: `watchFolder(folder)` loop (any batch re-reads the index and the open detail / body),
  a 60 s timer as fallback, and the title row's ↻ in every view.
- Filters and order (`waiting`, `includeClosed`, `sort`, `desc`) are kept in the mod's `localStorage`
  as `mail-tracking.filters`. `sort`: `default` (`defaultOrder`), `time` (`lastEventAt`, starts
  newest first), `id` (`idNumber`, starts lowest first); picking the current time / id again flips
  `desc`. Time and id sort everything shown, closed items included.
