---
name: herdr-extension
description: Build, change, test and deploy a Herdr (herdr-app) extension from this repository - a mod (panel, popup, overlay, link handler), a layout, keys or settings. Covers which Herdr documents to read first, where the source lives (herdr-app/ here, never ~/.config/herdr-app directly), how to verify without disturbing the person's window, and how to deploy with scripts/deploy.ps1. Use whenever the user asks to add or change anything in Herdr, a Herdr mod or layout, the Work Items / PRs / Claude Sessions / Files panels, or to update a mod after a Herdr upgrade, including requests written in Chinese (例如「做一個 herdr mod」「改 herdr 的面板」「herdr 更新後重新套用」).
---

# Herdr extension: read → build → test → deploy

The source of truth is `herdr-app/` in this repository. Herdr runs from `~/.config/herdr-app` (or `$HERDR_APP_HOME`); `scripts/deploy.ps1` copies the repository there. Never edit this repository's files in the Herdr home directly.

**Shell rule for every `herdr-app` command below** (`--skill`, `commands`, `status`, `shot`, `do`, `check`): run them from Git Bash (the Bash tool). `herdr-app.exe` is a GUI-subsystem program, so in PowerShell a direct call returns at once with no output and no exit code: an empty `status` would look like "no errors". In a PowerShell script use `Invoke-HerdrApp` from `scripts/common.ps1`. The `scripts/*.ps1` themselves need PowerShell 7 (`pwsh`).

## 0. Before anything: sync state
1. `git status --short --branch` in this repository.
2. `./scripts/deploy.ps1 -WhatIf`. If it warns that live files changed since the last deploy or pull, run `./scripts/pull.ps1` first and review `git diff`: those are the person's changes (Herdr's settings screen, an edit made in place) and must not be lost.

## 1. Read first (link to the source, do not copy it here)
Herdr rewrites its guide and API types on every start, so always read the installed version:

| Read | Why |
|---|---|
| `~/.config/herdr-app/AGENTS.md` | The installed guide. At least: "The files", "Layouts", "Mods: `mods/<name>/`", "Keys", "Layouts and mods other people made". It says what is shipped, what is generated, how hot reload works, and which commands exist. |
| `~/.config/herdr-app/herdr.d.ts` | The `herdr` module a mod imports: `run`, `exec`, `hc`, `readTextFile`, `writeTextFile`, `watchFolder`, `focused`, `panes`, `agents`, `spaces`, `shared`/`setShared`, `openOverlay`, `props`, `checking`. The doc comment above `run` lists the main app commands; `herdr-app commands` is the full list. |
| `~/.config/herdr-app/gpui-kit.d.ts` | The UI kit (`View`, `div`, `svg`, `h_flex`, `v_flex`, inputs, `cx.spawn`, `cx.timer`, `cx.notify`, `cx.open_url`). Large: search it for what you need instead of reading it whole. |
| `herdr-app --skill` | Driving the person's window from the shell, and where `hc` fits. |
| `herdr-app commands` | The exact arguments of each app command: JSON, so in Git Bash pipe it to `node -e` and filter by name. |
| `hc --help`, `hc <command> --help` | herdr-core: terminals and agents (`send`, `wait`, `read`, `run`). |
| `herdr-app/AGENTS.local.md` (this repository) | Decisions already made in this setup: which mods are clones, what to re-apply after a Herdr upgrade, verified quirks (`writeTextFile` rules, `explorer.exe` exit code, `scan.ps1` arguments). |
| `README.md` (this repository) | What each layout and mod does and depends on. |

For the `ado` mod also read [ado-tasks-for-claude-code](https://github.com/kkman021/ado-tasks-for-claude-code): its `hooks/ado.ts` / `hooks/tree.ts` (the shapes `model.js` mirrors), its `.claude/ado.json` setup, and its `claude-go` / `claude-go-pr` skills (the prompts Claude Go sends must keep their wording).

## 2. Build
- **A new mod**: create `herdr-app/mods/<name>/` with `mod.json` first, then `main.js` (a folder seen without `mod.json` is docked with the default). `"place": "none"` keeps it out of the window until a layout or another mod puts it there; say where it goes in the layout or add a `palette` entry.
- **A change to a shipped mod or layout**: never edit the shipped one (Herdr replaces it on start). Clone it in the Herdr home (`herdr-app do mod.clone --name <name> --as my-<name>` or `layout.clone`; check the arguments with `herdr-app commands`), then `./scripts/pull.ps1 -Add mods/my-<name>` and edit the copy here. Clones keep `cloned_from` in `mod.json`.
- **Keys**: `keys.json` is not tracked while it equals Herdr's defaults (AGENTS.md "Keys": any edit, even whitespace, makes the whole file yours and stops Herdr from adding new default shortcuts on upgrade). To change a key, edit `~/.config/herdr-app/keys.json` once, then `./scripts/pull.ps1 -Add keys.json` and keep editing it here.
- **pull.ps1 rules**: `-Add` takes only `mods/<name>`, `layouts/<name>.json` or `keys.json`, and refuses Herdr's shipped names (read from `installed.json`); a plain pull copies only files that changed live since the last deploy or pull, never over an undeployed repository edit.
- **After a Herdr upgrade**: compare each clone with its new shipped version (`diff` against `~/.config/herdr-app/mods/<shipped>/main.js`), re-apply the changes recorded in `AGENTS.local.md`, and keep asset paths pointing at the clone (`mods/my-<name>/...`).
- **Wiring**: a mod reached from a layout needs its block in `herdr-app/layouts/my-layout.json` (`{ "mod": "<name>", "props": {...} }`); the Work Items / PRs panels also need their buttons and `enabled` ids in `my-tabs/main.js`. Change every reference together.
- Keep pure logic (data shaping, parsing) in modules that do not import `herdr` or `gpui-kit`, like `mods/ado/model.js`, so `node --test` can cover it.
- Network, programs and files: a mod that calls `fetch`, `exec`, `hc` or reads outside its folder must say so in `README.md`. Never send a secret to a host the person has not trusted (see `mods/ado/trust.js`).

## 3. Test (cheapest first; stop at the first failure)
1. **Unit**: `node --import ./tests/loader.mjs --test "tests/*.test.mjs"`. `tests/loader.mjs` maps `import ... from "herdr"` to `tests/herdr-stub.mjs` (only `readTextFile` so far; add what a new test needs). Add tests for new pure logic.
2. **Load**: `herdr-app check herdr-app/mods/<name>` (Git Bash) loads the mod once (init and render with `checking()` true) and reports errors; it prints `check passed: <folder>` and exits 0 when the mod loads. It writes `gpui-kit.d.ts` and `jsconfig.json` into the folder; both are gitignored.
3. **Live data, read-only** (ado): `node --import ./tests/loader.mjs tests/ado-live.mjs <repo set up for ado-tasks> [id]`. Never write to an external service while testing.
4. **Deploy and look**: `./scripts/deploy.ps1`, then `herdr-app status` (`errors` must be empty) and `herdr-app shot <file.png>` and read the image.
   - To show a panel: `herdr-app do layout.select --stack panel-body --child <id>` and `herdr-app do layout.show --id panel`.
   - To test folder-dependent behaviour, open a temporary tab (`herdr-app do tab.new --name <test-name> --folder <dir> --focus false` or with focus), screenshot, then close it (`tab.close --id <id> --confirmed true`) and give focus back (`pane.focus --pane <the pane from status before>`). Leave the window as you found it.
   - Do not start, stop or restart herdr-app or herdr-core; do not create spaces or tabs you do not close.
   - There is no click command: interactions (buttons, pickers, right-click) need the person. Give them a short numbered checklist with the expected result of each click, and screenshot when they say a step is done.
5. Something that opens an agent or posts somewhere (Claude Go): test the mechanism with a harmless prompt in a temporary tab (for example `tab.new` with `argv ["claude"]` and `task` "reply OK only"), read it with `hc read <terminal>`, then close the tab.

## 4. Deploy and record
1. `./scripts/deploy.ps1 -WhatIf`, then `./scripts/deploy.ps1`. It backs up what it overwrites to `~/.config/herdr-app-backups/<time>-deploy/` and runs `herdr-app check` on every mod of this repository.
2. Update `herdr-app/AGENTS.local.md` (what changed, how it is wired, quirks found) and `README.md` (usage, dependencies, what it reads or runs). Deploy again so the Herdr home has the new notes.
3. Commit in this repository. No AI tool or model name in the message.
