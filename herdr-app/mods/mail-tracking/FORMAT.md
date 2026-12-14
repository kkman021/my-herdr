# Mail Tracking 資料夾格式

Mail Tracking 面板只**讀取**一個「追蹤資料夾」，不會寫入。資料夾的內容要由你自己的流程產生，例如請 Claude Code 讀信後依本格式整理，或寫個腳本匯出。同一個 mod 資料夾內的 `example/` 是一份完整的範例，可以直接在面板的設定頁選「使用範例資料夾」看效果。

```
<追蹤資料夾>/
  index.json                  追蹤項目列表：列表卡片與明細上半部的內容
  items/<id>.json             每個項目一個檔：背景、相關人員與事件時間軸
  bodies/<id>/<任意檔名>.md   每封信的原文（事件的 body 指向這裡），可省略
```

- 編碼一律 UTF-8，單檔最多 1 MiB（Herdr `readTextFile` 的上限）。
- 資料夾內任何檔案一變動，面板會自動重讀；另外每 60 秒重讀一次，標題列的 ↻ 可手動重讀。
- 欄位缺少或是 `null` 時，面板就不顯示該部分；只有標「必填」的欄位缺少時會出錯或略過該筆。
- 日期格式為 `YYYY-MM-DD`。時間格式為 `YYYY-MM-DDTHH:MM+08:00`（含時區），也可以只寫日期。時間比較採字串排序，所以同一份資料請用同一個時區。

## index.json

```json
{
  "updatedOn": "2026-12-14",
  "items": [ { ...項目... } ]
}
```

| 欄位 | 必填 | 型別 | 面板用途 |
|---|---|---|---|
| `items` | 必填 | array | 追蹤項目。沒有這個陣列時，面板顯示錯誤 |
| `updatedOn` | | 日期 | 標題列顯示「資料 <日期>」 |

其他頂層欄位（例如 `schemaVersion`、`nextId`）會被忽略，可依自己的流程自由加。

### 項目

| 欄位 | 必填 | 型別 | 面板用途 |
|---|---|---|---|
| `id` | 必填 | string | 項目編號，例如 `T-001`。也是 `items/<id>.json` 的檔名與「編號」排序的依據（取結尾數字：`T-002` < `T-010`）。只能用檔名合法的字元 |
| `status` | | `"active"` \| `"closed"` | `closed` 時預設隱藏，開「已結案」才顯示，色條變灰 |
| `title` | | string | 卡片與明細的標題 |
| `summary` | | string | 卡片的摘要：目前狀態，1 到 3 句 |
| `waitingOn` | | `"me"` \| `"them"` \| `"none"` | 誰要處理：`me` 黃色「我方處理」，`them` 藍色「等待對方」。也是「我方 / 對方」篩選與預設排序的依據 |
| `nextActions` | | `{owner, action, dueOn}[]` | 下一步。卡片顯示前 3 筆，明細顯示全部；`dueOn` 有值時顯示到期標籤 |
| `dueOn` | | 日期 \| null | 到期日：逾期與今天到期為紅色，3 天內為黃色 |
| `dueNote` | | string | 明細顯示「期限：…」 |
| `priority` | | `"high"` \| `"medium"` \| `"low"` \| null | 標籤，並影響預設排序 |
| `tags` | | string[] | 卡片底部的 `#tag` |
| `goal` | | string | 明細的「目標」 |
| `counterparts` | | `{name, role}[]` | 明細的「相關人員」 |
| `lastEventAt` | | 時間 | 卡片右上「N 天前」與「時間」排序的依據。應等於 `items/<id>.json` 最新一筆事件的 `at` |
| `lastEventFrom` | | string | 卡片右上的人名 |
| `lastCheckedOn` | | 日期 | 明細顯示「上次檢查」 |
| `nextCheckOn` | | 日期 \| null | 明細的「下次檢查」標籤 |
| `closed` | | `{on, reason}` \| null | 已結案時的日期與原因，顯示在卡片與明細 |
| `source` | | `"mail"` \| `"ado"` \| `"manual"` | `ado` 時明細的按鈕文字改為「開啟 Work Item」 |
| `mail` | | object | 信件來源：`link`（`https://` 開頭的信件串網址，卡片 `↗` 與明細「開啟 Outlook」使用）、`folder`（明細標題列右側顯示）、`pendingDraft`（`{savedAt, to, summary}` 或 null，有值時明細顯示「草稿未寄出」） |
| `ado` | | object | Azure DevOps 來源：`url`（`https://` 開頭，`↗` 開啟） |

非 `https://` 的連結一律不顯示 `↗`。

## items/<id>.json

```json
{
  "id": "T-001",
  "initiator": "Alice.Chen",
  "cc": ["Bob.Lin"],
  "startedOn": "2026-12-01",
  "joinedOn": "2026-12-01",
  "background": "",
  "events": [ { ...事件... } ]
}
```

點卡片時才讀取。檔案不存在時，明細仍會顯示 index 的內容，並在上方顯示錯誤。

| 欄位 | 型別 | 面板用途 |
|---|---|---|
| `events` | array | 時間軸。依 `at` 由新到舊顯示；`at` 相同時，陣列中較後面的排在上面 |
| `background` | string | 明細的「背景」 |
| `initiator` | string | 相關人員中標為「發起人」 |
| `cc` | string[] | 相關人員中的 Cc 列 |
| `startedOn`, `joinedOn` | 日期 | 相關人員下方的「開始 / 加入」日期 |

### 事件

| 欄位 | 型別 | 面板用途 |
|---|---|---|
| `at` | 時間或日期 | 顯示為 `MM-DD HH:MM` |
| `from` | string | 寄件人或執行者 |
| `kind` | string | 標籤與圓點顏色：`sent`（寄出，綠）、`received`（收到，藍）、`auto-reply`（自動回覆，灰）、`note`（筆記，紫），以及 `comment`、`state`、`assign`、`created` |
| `summary` | string | 這則事件的重點 |
| `body` | string \| null | 原文檔的**相對路徑**（相對於追蹤資料夾），例如 `bodies/T-001/2026-12-02T1449_Alice-Chen.md`。有值時事件可點開看原文。絕對路徑或含 `..` 的路徑會被拒絕 |

## bodies/<id>/*.md

每封信一個 Markdown 檔。開頭可以有 front matter（`---` 包住的 `key: value` 行），面板會把它顯示成上方的資訊框，其餘內容以 Markdown 渲染。front matter 的鍵名不限，建議：

```markdown
---
at: 2026-12-02T14:49+08:00
from: Alice.Chen
to: Sam.Lee
cc: Bob.Lin
subject: Project kickoff
attachments: none
---

Hi Sam,

信件內文……
```

沒有 front matter 時，整個檔案當作內文。檔名不限，但建議用 `<時間>_<寄件人>.md`，方便依時間排序與辨識。

## 檢查清單

產生資料後，確認：
1. `index.json` 是合法 JSON，且有 `items` 陣列，每筆都有 `id`。
2. 每個 `id` 都有 `items/<id>.json`。
3. 每個事件的 `body` 不是 `null` 時，該檔案存在於追蹤資料夾內。
4. `lastEventAt` / `lastEventFrom` 與該項目最新一筆事件一致（否則卡片上的時間與「時間」排序會不準）。
