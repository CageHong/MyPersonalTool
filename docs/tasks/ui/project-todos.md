# UI:專案待辦（唯讀）

專案待辦掃描第一版（唯讀）的畫面行為。規格與理由見 `docs/tasks/decisions.md` §6l，檔案格式見 `docs/tasks/project-todos-format.md`。

## 左欄「專案」區塊（`CategoryColumn`）

- 位置固定在自訂清單區下方、「習慣」上方。
- 設定檔不存在（`GET /api/tasks/project-todos` 回 `configured: false`）時，整個「專案」區塊（含分隔線與標題）不出現。
- 已設定但一個專案都沒找到時，照樣顯示「專案」標題，底下一行小字「沒有找到專案待辦」。
- 每一列為單純的選取按鈕，不可拖曳、沒有 `⋯` 按鈕與右鍵選單。
- 顯示內容：專案名稱；若 `missing` 為 `true` 顯示「找不到檔案」；否則有問題（`issueCount > 0`）時顯示警告標記 `!`，有未完成最外層任務（`openCount > 0`）時顯示筆數（0 不顯示）。

## 網址與選取

- 專案清單網址為 `?view=project&project=<id>`；右欄選取項目為 `?view=project&project=<id>&line=<line>`（`line` 為 1-based 行號）。
- 專案 id 須符合 `PROJECT_TODO_ID_PATTERN`（12 碼英數、`-`、`_`）；id 無效、專案不存在或 `configured: false` 時回到預設視圖（`open`）。
- **已知限制**：同步後若檔案上方插入或刪除行，`line` 可能指到另一個任務；這是 §6l 第一版不配 ID 的已知限制，待雙向寫回時以 Obsidian 區塊 ID（`^xxxx`）解決。若同步後原行號已找不到任何任務或子任務，前端自動從網址移除 `line`，右欄回到「未選取任務」空狀態。

## 中欄「專案清單」（`ProjectTodoList`）與右欄「唯讀詳情」（`ProjectTodoDetail`）

- 切進專案清單、切換專案或按標題旁「同步」鈕時，平行抓取 `GET /api/tasks/project-todos/:id` 與 `GET /api/tasks/project-todos`，讓左欄的計數、警告與 `missing` 狀態同步更新。
- 頂端 issues 區：每筆顯示「錯誤／警告 ＋ 第 N 行：<中文原因>」，錯誤與警告以語意色區分。
- 任務依檔案內的 `##` 分組與行順序顯示，無分組／排序選單、無新增列、勾選框僅顯示完成狀態與優先級框線且不可點。子任務縮排顯示於母任務下；已勾選（`[x]`）項目留在原分組顯示為已完成。
- `missing: true` 時顯示「找不到檔案」與完整路徑；若 `origin === 'manual'`，顯示「移除」鈕，經 `ConfirmDialog` 確認後送 `DELETE /api/tasks/project-todos/:id`，成功後重抓左欄並回到預設視圖（`open`）。
- 點任務或子任務列時於右欄唯讀顯示：標題、若為子任務則顯示母任務名稱、分組、截止日、優先級、若為母任務且有子任務則列出唯讀子任務、來源檔案路徑與行號（`path:line`）。無編輯欄位與刪除鈕。

## 「今天 / 未來 7 天」的「專案」分組（`ProjectDueSection`）

- 僅在 `configured: true` 且位於 `today` 或 `next7` 視圖時抓取 `GET /api/tasks/project-todos/dated`，以 `useToday()` 的日期呼叫 `filterProjectTodosByScope` 篩選（含逾期）。
- 於中欄最後另收一組「專案」（標題「專案」加筆數），不受中欄分組與排序設定影響。每列唯讀；若為子任務，標題旁以小字標示母任務名稱；右側顯示專案名稱與截止日。點擊後導向 `?view=project&project=<projectId>&line=<line>`。
- 若「今天 / 未來 7 天」沒有一般任務但「專案」組有項目，中欄不顯示「這個檢視目前沒有任務」空狀態；兩者都沒有時照舊顯示。
- 左欄「今天 / 未來 7 天」的未完成筆數不含專案項目。
