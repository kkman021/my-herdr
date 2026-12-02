# my-herdr

個人 Herdr（herdr-app）自訂內容的來源 repo：自建 layout、mods 與設定，另含 `tmux-shim/`（不屬於 Herdr home）。Herdr 本身讀的是 `~/.config/herdr-app`，這裡是唯一的編輯來源，部署＝把 `herdr-app/` 複製過去。

## 規則
- 所有 Herdr 異動都在本 repo 的 `herdr-app/` 進行，再用 `scripts/deploy.ps1` 部署。不直接編輯 `~/.config/herdr-app` 下屬於本 repo 的檔案。
- 若線上檔案已被改動（Herdr 設定畫面寫入 `settings.json`、在線上直接修改、`mod.clone` / `layout.clone` 產生新項目），先用 `scripts/pull.ps1` 拉回 repo，再修改與部署。
- 做任何 Herdr 擴充（新 mod、改 layout、改快捷鍵、改既有 mod）前，先使用 project skill `herdr-extension`（`.claude/skills/herdr-extension/SKILL.md`），依其順序閱讀文件、實作、測試、部署。
- Herdr 內建的 mod 與 layout（`installed.json` 列出者）不放進本 repo、不直接修改；要改就先 clone（`mod.clone` / `layout.clone`），再以 `pull.ps1 -Add` 納入。
- 不納入本 repo 的檔案：
  - Herdr 產生或改寫的：`AGENTS.md`、`*.d.ts`（含各 mod 的 `gpui-kit.d.ts`）、各 mod 的 `jsconfig.json`、`frame/`、`icons/`、`themes/`（內建）、`layouts/.state/`、`herdr-app.sock`、`update-notes*`、狀態檔（`view.json`、`shared.json`、`data/`、`seen.json`、`installed.json`、`window.json`、`windows.json`）、`.my-herdr-deployed.json`（部署腳本的 hash 清單，`$source` 記錄本機 clone 路徑）。
  - 目前與預設相同而刻意不追蹤的：`keys.json`（任何編輯都會讓 Herdr 升級時不再更新預設快捷鍵；要改快捷鍵時才用 `pull.ps1 -Add keys.json` 納入）、`programs.json`（尚未建立）。
- `herdr-app` 是 GUI 程式，在 PowerShell 直接呼叫不會等待也沒有輸出；`herdr-app` 指令一律在 Git Bash 執行，PowerShell 腳本中使用 `Invoke-HerdrApp`。
- 修改時，所有引用處必須一併修改（例如 mod 名稱、layout 的 block id、`my-tabs` 的面板按鈕）。
- 每次異動同步更新：`herdr-app/AGENTS.local.md`（給在 Herdr home 工作的 agent 讀的設定筆記）與 `README.md`（每個 layout / mod 的用法與相依）。
- `tmux-shim/` 的規則：只用 Node 內建模組，不加 `package.json`、不加建置步驟；所有 `hc` 呼叫只經過 `hc.mjs`；Claude Code 的 tmux 指令序列沒有官方文件，改動對應前先設 `HC_TMUX_LOG` 取得實際呼叫；行為或環境變數有變時同步更新 `README.md` 的 `tmux-shim` 一節與 `tests/tmux-shim.test.mjs`。
- 不得提交任何 PAT 或 token；ADO 的 PAT 存在各 repo 自己的 `.claude/settings.local.json`，不在這裡。
- commit 訊息不得出現 Claude 相關字眼。

## 目錄
| 路徑 | 內容 |
|---|---|
| `herdr-app/` | 與 `~/.config/herdr-app` 同結構的部署內容：`AGENTS.local.md`、`settings.json`、`layouts/my-layout.json`、`mods/<自建或 clone 的 mod>/` |
| `scripts/deploy.ps1` | repo → Herdr home。只複製有差異的檔案、`mod.json` 先寫、移除 repo 已刪的 mod 檔案、備份到 `~/.config/herdr-app-backups/<時間>-deploy/`、部署後對每個 mod 跑 `herdr-app check` |
| `scripts/pull.ps1` | Herdr home → repo，只拉回線上改過的檔案，不覆蓋 repo 尚未部署的修改。`-Add mods/<name>`、`layouts/<name>.json` 或 `keys.json` 開始追蹤新項目（拒絕 Herdr 內建名稱） |
| `tmux-shim/` | tmux 相容 CLI（`tmux.cmd` 加 `.mjs`，純 Node、無套件、無建置）：把 Claude Code agent team 的 tmux 呼叫轉成 `hc`，teammate 開在 leader 底下的 hc terminal。不部署到 Herdr home，不受 `deploy.ps1` / `pull.ps1` 管理 |
| `scripts/install-tmux-shim.ps1` | `tmux-shim/` → `%LOCALAPPDATA%\Programs\herdr-tmux-shim`。`-Enable` 放到使用者 PATH 最前面，`-Disable` 移除；不改 `~/.claude/settings.json` |
| `scripts/common.ps1` | 共用函式；`herdr-app.exe` 是 GUI 程式，PowerShell 必須以 `Start-Process -Wait` 呼叫才拿得到輸出與 exit code |
| `tests/` | `node --test` 單元測試（`herdr` 模組以 `tests/herdr-stub.mjs` 取代）與 `ado-live.mjs` 唯讀實測 |
| `licenses/` | `herdr-Apache-2.0.txt`（`my-files`、`my-tabs`、`my-layout` 修改自 Herdr 內建項目）與 `THIRD-PARTY-NOTICES.md`（Herdr 改寫片段、Lucide / Feather 圖示）。新增複製自 Herdr 或第三方的內容時要同步更新 |

## 指令（PowerShell 7）
- 預覽部署：`./scripts/deploy.ps1 -WhatIf`
- 部署：`./scripts/deploy.ps1`（線上有未拉回的改動、或線上有 repo 不認得的檔案時會拒絕；確定要覆蓋加 `-Force`，備份照做）
- 拉回線上改動：`./scripts/pull.ps1`
- 單元測試：`node --import ./tests/loader.mjs --test "tests/*.test.mjs"`
- 安裝 tmux shim：`./scripts/install-tmux-shim.ps1`（改過 `tmux-shim/` 後要重跑才會生效；`-WhatIf` 預覽）
- ADO 唯讀實測：`node --import ./tests/loader.mjs tests/ado-live.mjs <已設定 ado-tasks 的 repo 路徑> [work item id]`
- 部署後確認（Git Bash）：`herdr-app status`（`errors` 應為空）

## 相關
- `ado` mod 讀取 [ado-tasks-for-claude-code](https://github.com/kkman021/ado-tasks-for-claude-code) plugin 的設定檔格式（`.claude/ado.json` + `.claude/settings.local.json`），`model.js` 移植自該 plugin 的 `hooks/ado.ts` 與 `hooks/tree.ts`，Claude Go 送出的 prompt 呼叫該 plugin 的 `ado-tasks:claude-go` / `ado-tasks:claude-go-pr` skill。改動這些行為時要與該 repo 保持一致。
