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
  `mods/my-files/` asset paths, and the two-line Apache-2.0 modification notice at the top.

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
