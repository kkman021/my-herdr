# my-herdr

個人的 [Herdr](https://herdr.dev) 桌面版（herdr-app）自訂內容：一個 layout、五個 mod 與設定，另有一個讓 Claude Code teammate 開在 hc terminal 的 tmux shim。`herdr-app/` 的結構與 Herdr home（`~/.config/herdr-app`）相同，部署就是把它複製過去。

| 項目 | 類型 | 一句話 |
|---|---|---|
| [`my-layout`](#my-layout) | layout | 以內建 `main` 為底，加上 Claude Sessions 側欄區塊與 Work Items / PRs 面板 |
| [`ado`](#ado) | mod（自建） | Azure DevOps 的 Work Items 與 Pull Requests 兩個面板，含 Claude Go |
| [`claude-sessions`](#claude-sessions) | mod（自建） | 目前專案的 Claude Code sessions，點一下切過去或 resume |
| [`file-actions`](#file-actions) | mod（自建） | Files 面板的右鍵選單（在檔案總管中顯示、以 VS Code 開啟） |
| [`my-files`](#my-files) | mod（clone 自 `files` 0.1.18） | 內建 Files 面板加上檔案類型圖示、git 狀態顏色、右鍵選單、Markdown 渲染預覽與編輯存檔 |
| [`my-tabs`](#my-tabs) | mod（clone 自 `tabs` 0.1.18） | 內建 tab 列加上 Work Items、PRs 面板按鈕 |
| `settings.json` | 設定 | 字型 Source Code Pro、深色、關閉 telemetry |
| [`tmux-shim`](#tmux-shim) | CLI（自建，不在 Herdr home） | Claude Code agent team 的 teammate 改開在 hc terminal，列在 leader 底下 |

## 安裝

需求：Herdr 桌面版（已啟動過一次，`~/.config/herdr-app` 已存在）、PowerShell 7（`pwsh`）。執行測試與 `tmux-shim` 另需 Node.js 22 以上。

```powershell
git clone https://github.com/kkman021/my-herdr.git
cd my-herdr
./scripts/deploy.ps1 -WhatIf     # 預覽
./scripts/deploy.ps1             # 部署，並對每個 mod 跑 herdr-app check
herdr-app do layout.switch --name my-layout
```

- `deploy.ps1` 只複製有差異的檔案，覆蓋或刪除前先備份到 `~/.config/herdr-app-backups/<時間>-deploy/`，不動 Herdr 內建與產生的檔案。
- 在已經使用中的 Herdr 上第一次部署時，與 repo 不同的既有檔案會被擋下，避免覆蓋你的設定。確認要以 repo 為準就加 `-Force`（一樣會備份）；要保留線上的版本則先跑 `./scripts/pull.ps1`。
- 只想要部分內容時，手動把對應的 `herdr-app/mods/<name>/` 複製到 `~/.config/herdr-app/mods/`，再依下面各節的「相依」補齊。
- 換回原本的 layout：`herdr-app do layout.switch --name main`（`ctrl-shift-l` 是依序切換所有 layout，不是直接回到 main）。
- `herdr-app` 是 GUI 程式：在 PowerShell 直接執行它的指令（`do`、`status`、`check` ...）不會等待也看不到輸出，請在 Git Bash 執行，或用 `scripts/common.ps1` 的 `Invoke-HerdrApp`。部署腳本內部已這樣處理。

## 維護方式

這個 repo 是唯一的編輯來源，Herdr home 只是部署目標。

- 改 repo 的 `herdr-app/` → `./scripts/deploy.ps1`。
- 在 Herdr 裡改了設定（設定畫面會寫 `settings.json`）或直接改了線上檔案 → `./scripts/pull.ps1` 拉回，`git diff` 檢查後 commit。
- 新追蹤一個在 Herdr home 建立或 clone 的項目 → `./scripts/pull.ps1 -Add mods/<name>`、`-Add layouts/<name>.json` 或 `-Add keys.json`（改過快捷鍵時；目前的 `keys.json` 與 Herdr 預設相同，所以不追蹤，以免 Herdr 升級時不再更新預設快捷鍵）。Herdr 內建的 mod、layout 會被拒絕，要先 clone。
- `pull.ps1` 只拉回「上次部署或拉回之後在線上被改過」的檔案；repo 裡尚未部署的修改不會被覆蓋。
- Herdr 升級後，若內建 `files` 或 `tabs` 有變，比對新版後把 `my-files`、`my-tabs` 的改動重新套用（改動位置列在 `herdr-app/AGENTS.local.md`）。
- 移除一個由本 repo 部署的 mod：
  1. 刪掉 `herdr-app/mods/<name>/`，同一個 commit 內移除所有引用處：`my-layout.json` 中用到它的區塊、`my-tabs/main.js` 的按鈕與 `enabled`、本 README 對應的段落、`herdr-app/AGENTS.local.md` 的筆記、`licenses/THIRD-PARTY-NOTICES.md` 的條目。只刪一半，layout 會指向不存在的 mod，或按鈕會切到空的面板。
  2. `./scripts/deploy.ps1 -WhatIf` 確認列出 `remove mods/<name>/...`，再 `./scripts/deploy.ps1`。deploy 依 `.my-herdr-deployed.json` 得知該 mod 曾由本 repo 部署，刪除線上檔案前先備份。
  3. deploy 不刪 Herdr 產生的檔案（`gpui-kit.d.ts`、`jsconfig.json`）與 mod 執行時的資料，需要時手動刪：`~/.config/herdr-app/mods/<name>/`、`~/.config/herdr-app/data/<name>/`。mod 寫入的 shared state 會留在 Herdr 內，不影響其他 mod。
  4. `herdr-app status`（Git Bash）的 `errors` 應為空。
  - 不是本 repo 部署的 mod（手動複製進去的）deploy 不會處理：先移除 layout 中的引用，再手動刪資料夾。Herdr 內建的 mod 無法移除（啟動時會重裝），只能從 layout 拿掉。
- 用 Claude Code 在本 repo 工作時，`CLAUDE.md` 與 project skill `herdr-extension`（`.claude/skills/herdr-extension/SKILL.md`）說明要先讀的 Herdr 文件、實作方式、測試與部署步驟。

## my-layout

以內建 `main` layout clone 而來（`layouts/my-layout.json`）。

- 左側欄 `sidebar-lists`：`spaces` → `agents` → `claude-sessions`（固定 136px）。
- 上方 tab 列：`my-tabs`（取代內建 `tabs`）。
- 右側面板 stack `panel-body`：`files`（`my-files`）、`changes`（內建）、`ado-work-items`（`ado`，`{"view":"work-items"}`）、`ado-pull-requests`（`ado`，`{"view":"pull-requests"}`）。
- 其餘區塊（`workspace-chrome`、`pane`、`workspace-status` 等）沿用內建 mod。

**相依**：本 repo 的 `my-tabs`、`my-files`、`file-actions`、`ado`、`claude-sessions`，以及 Herdr 內建的 `workspace-chrome`、`spaces`、`agents`、`pane`、`changes`、`workspace-status`。

## ado

Azure DevOps 面板，跟隨焦點 terminal 的資料夾，往上（最多 16 層，停在磁碟根、UNC share 根或 `/`）找 `.claude/ado.json`，顯示該專案的內容。

**Work Items**（`{"view":"work-items"}`）
- 列出 work items 的父子樹（含未符合篩選但用來定位的上層項目，以淡色顯示）。
- 樹狀收合：有子項目的列最左邊有箭頭可收合／展開，類型後面顯示下一層的數量，例如 `Epic (8)`；標題列右側兩個按鈕「全部展開」「全部收合」。收合狀態依專案保存。
- Pin：每列的圖釘把 work item 加入列表上方的 **Pinned** 區塊（依 pin 的順序、平面列出，不受篩選影響，已關閉或指派給別人也照樣顯示）；Pinned 列上的圖釘或明細頁的 Unpin 取消。被 pin 的項目仍留在下方的樹中（圖釘以黃色顯示）。Pin 清單依專案保存在本機。
- 篩選：Owner（Me / Everyone / 清單中的人）、Iteration、Include closed；篩選條件依專案保存。
- 點一列看明細：Area、Iteration、Tags、父子關係、Description、Acceptance criteria、Repro steps、最近 20 則留言。`↗` 用瀏覽器開啟。
- **Claude Go**：按一下，在目前 space 最後開一個新 tab（不切換畫面），於 repo 根目錄啟動 `claude`，第一則訊息為 `使用 ado-tasks:claude-go skill 處理 Azure DevOps <Type> #<id>「<title>」(<url>)`。

**Pull Requests**（`{"view":"pull-requests"}`）
- 依 repository 列出進行中的 PR，以及 Claude Code Review pipeline 的結論（PR status `ai-review/claude-code-review`）。
- 明細：結論與嚴重度統計、審查是否過期（之後又有新推送）、關聯的 work items、審查摘要、每則 finding（點擊開啟該討論串）。
- **Claude Go**：同上，新 tab 執行 `ado-tasks:claude-go-pr`，處理 `!<id>` 的審查 findings。

**設定**：與 [ado-tasks-for-claude-code](https://github.com/kkman021/ado-tasks-for-claude-code) plugin 共用、各 repo 各自一份：
- `.claude/ado.json`：`{ "projectUrl": "https://<org>.visualstudio.com/<Project>", "patEnv": "ADO_PAT_XXX" }`
- `.claude/settings.local.json`：`{ "env": { "ADO_PAT_XXX": "<PAT>" } }`（需加入 `.gitignore`）
- 沒有設定時，面板會顯示兩步驟的 Setup 表單，寫入上述兩個檔案（只限本機），並把 `.claude/settings.local.json` 加入 `.gitignore`；也可以在 Claude Code 用 plugin 的 `/ado-tasks` 設定。
- PAT 權限：Work Items (Read)；PRs 面板另需 Code (Read)。

**限制**：Claude Go 只在本機 space 驗證過；遠端機器上的 space 未測試。

**它會做的事**：以 PAT 呼叫 Azure DevOps REST（唯讀；Pinned 區塊另以 id 批次讀取被 pin 的項目）；PAT 只送給 `dev.azure.com`、`*.visualstudio.com`，其他 https 主機需按一次 Allow，http 一律拒絕；Setup 會寫入 repo 的 `.claude/` 與 `.gitignore`；Claude Go 以 `tab.new` 啟動 `claude`。

**相依**：
- 面板要出現：`my-layout` 的兩個 `panel-body` 區塊與 `my-tabs` 的兩個按鈕（`mod.json` 是 `"place": "none"`，單獨安裝不會自動出現）。
- Claude Go：`claude` 在 PATH 上，且 Claude Code 已安裝 [ado-tasks-for-claude-code](https://github.com/kkman021/ado-tasks-for-claude-code) plugin（提供 `claude-go`、`claude-go-pr` skill 與 ADO MCP 工具）。
- PRs 面板的審查結論：PR 所在 repo 要有 Claude Code Review pipeline 寫入 PR status 與 threads。

## claude-sessions

左側欄區塊，列出焦點 terminal 所屬專案最近 30 個 Claude Code sessions（新到舊），每列顯示標題（`custom-title` 或 `ai-title`，否則第一則使用者訊息）。

- 點一下：若有 Claude agent 正在執行該 session（以終端標題比對）就切過去，否則開新 tab 執行 `claude --resume <id>`（資料夾為該 session 的 cwd）。
- 專案資料夾：`hc get <焦點 terminal>` 的 `foreground.cwd`，否則同一筆結果的 terminal `cwd`，否則焦點 pane 的 cwd，否則 space 資料夾；再往上找有對應 `~/.claude/projects/<key>` 的最近一層。
- 每 15 秒（視窗可見時）、焦點換 terminal 時、按 ↻ 時更新；遠端 space 不列出。

**相依**：Windows + PowerShell 7（`scan.ps1` 讀取 `.jsonl`）、Claude Code（`~/.claude/projects`）、`claude` 在 PATH 上（resume 用）；Herdr 內建的 `mods/workspace-chrome/spinner.svg`，以及 layout 中 id 為 `sidebar` 的節點（側欄寬度判斷）。**它會做的事**：讀 `~/.claude/projects` 下的 session 檔、執行 `pwsh` 與 `hc get`。

## file-actions

`my-files` 在檔案或資料夾上按右鍵時開啟的 popup 選單。↑/↓ 選擇，Enter 執行，Esc 關閉。
- **在檔案總管中顯示 / 開啟**：檔案會被選取；資料夾直接開啟（`explorer.exe`）。
- **以 VS Code 開啟**：檔案或資料夾交給 VS Code（已開啟時送進現有視窗）。

新增動作：在 `actions.js` 的 `ACTIONS` 加一筆（`id`、`label(target)`、`available(target)`、`run(target)`），並調整 `my-files` `openActions()` 的 popup 高度（每列 31px）。

**相依**：`my-files`（唯一的開啟者）；兩個動作都只在 Windows、本機 space 出現。VS Code 需已安裝：以 `powershell` 找 PATH 上的 `code.cmd`，再退而找 `%LOCALAPPDATA%\Programs\Microsoft VS Code`、`%ProgramFiles%\Microsoft VS Code`，以 `Start-Process` 啟動其中的 `Code.exe`。

## my-files

內建 `files` 0.1.18 的 clone，改動：
- import `openOverlay`；新增 `absolutePath()`（列的路徑轉成平台格式的絕對路徑）與 `openActions()`。
- 每一列加 `.on_mouse_down("right", ...)` 開啟 `file-actions`（傳入 `{ target: { path, dir, on } }`）。
- 圖示路徑改為 `mods/my-files/...`。
- 檔案預覽移到 `preview.js`（`FilePreview`），規則在 `edit.js`（純函式，有單元測試）：
  - `.md`、`.markdown`、`.mdx` 預設顯示渲染結果（`TextView.markdown`），標題列的 **原始碼** / **預覽** 按鈕切換；渲染內容即時反映編輯中的文字。
  - 本機檔案可直接編輯，有變更時標題列出現 **儲存**，或在編輯器內按 Ctrl+S。存檔保留原檔的換行（CRLF / LF）。
  - 存檔時檔案已在外部被改過：出現「檔案已在外部變更」列，可 **重新載入**（放棄自己的修改）或 **覆寫**。
  - 有未儲存變更時點其他檔案或 ←：先詢問（**放棄變更** / **取消**）。焦點移到其他資料夾時，未儲存的內容保留在記憶體，回到該資料夾時還原（Herdr 重新載入 mod 或重啟後就不在）；若檔案期間被刪除，仍顯示未儲存內容，儲存會重新建立檔案。
  - 混用 CRLF / LF 的檔案開啟時不算變更；編輯後儲存會統一成 CRLF。
  - 唯讀：遠端 space 的檔案（`writeTextFile` 只能寫本機）、超過 400,000 字元的檔案（只顯示前段）。
- 標題列右側的「全部折疊」按鈕（`collapse.svg`，有展開的資料夾時才出現）：一次收起所有資料夾。
- 檔案類型圖示（`icons.js`、`icons/`）：依完整檔名、再依副檔名（由長到短，`d.ts` 先於 `ts`）挑 Material Icon Theme 的圖示，資料夾依名稱（`src`、`tests`、`.github` …，展開時用 open 版本）。圖示是精選子集（約 180 個 SVG），沒收錄的類型用通用的 file / folder 圖示。增減類型：改 `scripts/icons.mjs` 的 `KEEP`，執行 `node scripts/icons.mjs <herdr-powertools>/packages/file-explorer/mods/file-explorer/icons` 重新產生。
- Git 狀態（`git-marks.js`，純函式，有單元測試）：在 git repo 內時，以 `git status --porcelain=v1 -z --no-renames --untracked-files=all --ignored=matching` 判斷每一列：

  | 狀態 | 顯示 |
  |---|---|
  | 已追蹤、無變更 | 一般文字顏色 |
  | 已修改 | 黃色檔名 + `M` |
  | 新增（已 stage） | 綠色檔名 + `A` |
  | 未追蹤 | 綠色檔名 + `U` |
  | 已刪除（staged，仍在清單時） | 紅色檔名 + `D` |
  | 衝突 | 紅色檔名 + `!` |
  | 被 ignore | 淡色檔名、圖示半透明；被 ignore 的資料夾底下全部淡色 |
  | 資料夾內有變更 | 資料夾名稱用其中最需要注意的狀態顏色（衝突 > 修改 > 刪除 > 新增 > 未追蹤）+ `●` |

  - 列與 git 路徑的對應以 `git rev-parse --show-toplevel --show-prefix` 為準，不受 pane 資料夾的寫法（反斜線、大小寫、junction、8.3 短檔名）影響。
  - 掃描結果以自己的 key（`my-files.repoStatus.v1`）快取，不與內建 Changes 面板共用（共用的話 Changes 會把 ignore 的檔案當成變更）。

**相依**：`file-actions`；由 `my-layout` 的 `panel-body` 使用。**它會做的事**：讀取並（按儲存時）寫入焦點資料夾下的檔案；在資料夾內執行 `git rev-parse`、`git status`（唯讀，不寫 `.git`）。

## my-tabs

內建 `tabs` 0.1.18 的 clone，改動：
- 在 Files / Changes 後加上 **Work Items**、**PRs** 兩個面板按鈕（`layout.select` `panel-body` 對應區塊 + `layout.show panel`；再按一次收起）。
- 把 `ado-work-items`、`ado-pull-requests` 加入 `enabled`，讓各 space 的面板記憶能還原它們。
- 視窗按鈕圖示路徑改為 `mods/my-tabs/...`。

**相依**：`ado`（按鈕圖示 `mods/ado/board.svg`、`mods/ado/pull-request.svg`）與 `my-layout` 的 `panel`、`panel-body` 節點；Herdr 內建的 `menu`、`new-menu` mod 與 `mods/files/file.svg`、`mods/changes/changes.svg`、`mods/pane/close.svg` 圖示。

## tmux-shim

讓 Claude Code agent team 的 teammate 各自開在 hc terminal 裡，並列在 leader 的 terminal 底下成為子 agent，而不是全部跑在 leader 的行程內。它不是 Herdr 的 mod，不部署到 Herdr home。

**原理**：Claude Code 的 `teammateMode` 設為 `tmux` 時，會呼叫 PATH 上的 `tmux` 來建立 pane。`tmux-shim/tmux.cmd` 排在 PATH 最前面接下這些呼叫，改用 `hc run` 建立 terminal。leader 與 teammate 之間的訊息走 Claude Code 自己的 mailbox，shim 只負責開關 terminal，不傳遞工作內容，leader 也讀不到 teammate 的畫面。

**安裝與啟用**

```powershell
./scripts/install-tmux-shim.ps1 -WhatIf    # 預覽
./scripts/install-tmux-shim.ps1 -Enable    # 複製到 %LOCALAPPDATA%\Programs\herdr-tmux-shim 並放到使用者 PATH 最前面
```

接著在 `~/.claude/settings.json` 加上 `"teammateMode": "tmux"`（腳本不改這個檔案），然後重啟 Herdr、hc core 與 Claude Code：PATH 與 `teammateMode` 都是在行程啟動時讀取的。停用：`./scripts/install-tmux-shim.ps1 -Disable`，並把 `teammateMode` 改回 `in-process`。

**行為**

- 只處理 Claude Code 的 teammate socket（`-L claude-swarm-<leader pid>`）。其餘呼叫原樣轉給 PATH 上自己目錄以外的第一個 `tmux.exe`（例如 psmux），所以手動使用 tmux 與其他工具不受影響；沒有真正的 tmux 時只回應 `tmux -V`。
- teammate 預設不佔 tab，只出現在 leader 的子 agent 清單；設 `HC_TMUX_TAB=1` 時改開成 leader 所在 space 的 tab。在 hc terminal 以外執行 Claude 時，teammate 開成沒有父層的 hc terminal。
- 每個 Claude session 一個狀態檔（`%LOCALAPPDATA%\herdr-tmux-shim\state\<socket>.json`），多個 session 互不干擾。
- leader 正常結束或停止 teammate 時，Claude Code 會呼叫 `kill-pane`，terminal 隨之移除。leader 被強制終止時不會有這個呼叫；shim 每次被呼叫時會檢查其他 session 的 leader 行程是否還在，不在就關掉它留下的 terminal。清理發生在下一次有人呼叫 `tmux` 時（例如 `tmux -V`），不是即時的。
- 關閉 terminal 前會比對 label，只關自己建立的。

**環境變數**（都是選用）

| 變數 | 用途 |
|---|---|
| `HC_TMUX_TAB=1` | teammate 開成 leader 所在 space 的 tab |
| `HC_TMUX_LOG=<檔案>` | 每次呼叫記一行（時間、exit code、耗時、參數）；未知的 tmux 指令標 `unhandled` |
| `HC_TMUX_REAL=<tmux.exe 絕對路徑>` | 指定真正的 tmux，不用 PATH 搜尋 |
| `HC_TMUX_SH=<sh.exe 路徑>` | 指定執行 teammate 啟動指令的 POSIX shell，預設為 Git for Windows 的 `sh.exe` |
| `HC_TMUX_STATE_DIR=<目錄>` | 狀態檔位置 |
| `HC_BIN_PATH=<hc.exe 絕對路徑>` | 指定 hc，預設 `%LOCALAPPDATA%\Programs\herdr-core\hc.exe` |

**相依**：Node.js 22 以上（`tmux.cmd` 以 `node` 執行，無 npm 套件、無建置步驟）、herdr-core（`hc`）、Git for Windows（`sh.exe`）、Claude Code 並啟用 agent teams（`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`）。

**限制**

- Claude Code 沒有為 tmux 模式的指令序列提供文件，這裡的對應來自對 2.1.333 的實際觀察。升級 Claude Code 後若 teammate 起不來，設 `HC_TMUX_LOG` 看是否出現 `unhandled` 的新指令。
- 參數會經過 `cmd.exe`（`tmux.cmd` 的 `%*`）。`cmd` 會展開引號內的 `%名稱%`，所以專案路徑或 teammate 名稱含 `%` 時參數可能被改寫。
- 只在 Windows 驗證過。

## 測試

```powershell
node --import ./tests/loader.mjs --test "tests/*.test.mjs"           # ado 的 model / config、my-files 預覽規則與 tmux-shim 的單元測試
node --import ./tests/loader.mjs tests/ado-live.mjs <repo 路徑> [id]   # 對真實 ADO 專案唯讀實測
herdr-app check herdr-app/mods/<name>                               # 載入檢查（Git Bash；PowerShell 見 scripts/common.ps1）
```

## 授權

- `my-files`、`my-tabs` 與 `my-layout` 修改自 [Herdr](https://github.com/herdrdev/herdr) 內建的 `files`、`tabs` mod 與 `main` layout；`claude-sessions`、`ado`、`file-actions` 中有少量輔助程式碼改寫自 Herdr 內建 mod。Herdr 以 Apache License 2.0 授權，全文見 [`licenses/herdr-Apache-2.0.txt`](licenses/herdr-Apache-2.0.txt)；修改處列於上方各節與各 `main.js` 開頭。
- `my-files` 的 `chevron-down.svg`、`chevron-right.svg`、`collapse.svg`（`chevrons-down-up`）為 Lucide 圖示（ISC；兩個 chevron 衍生自 Feather，MIT），`ado` 的兩個圖示為 Lucide 風格；授權全文見 [`licenses/THIRD-PARTY-NOTICES.md`](licenses/THIRD-PARTY-NOTICES.md)。
- `my-files/icons/` 為 [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) 5.40.0 的部分圖示（MIT，授權在 `icons/LICENSE`）；`my-files/icons.js` 改寫自 [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) 的 file-explorer（Apache License 2.0）。
- `tmux-shim` 為本 repo 作者自行撰寫，未複製 tmux、psmux 或 Claude Code 的程式碼。
- 其餘內容為本 repo 作者自行撰寫，目前未附授權條款（公開 repo 未附授權即保留所有權利）。
