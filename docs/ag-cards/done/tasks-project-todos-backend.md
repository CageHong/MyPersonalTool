# tasks-project-todos-backend

**先擬計畫。** 分支 `gemini/tasks-project-todos`(已從 main 開好,主線的測試已 commit)。

## 目標

實作專案待辦掃描第一版(唯讀)的後端:解析、找檔案、讀設定、API。規格是 `docs/tasks/decisions.md` §6l 全節與 `docs/tasks/project-todos-format.md`。前端(左欄、清單視圖、今天/未來 7 天的「專案」組)是下一張卡,這張不做。

## 背景(相關規則、文件)

- `docs/tasks/decisions.md` §6l、`docs/tasks/project-todos-format.md`
- `docs/platform/decisions.md` §171、§174(個人路徑走設定)
- 設定檔讀取可參考 `src/platform/notify/telegram.ts` 的 `loadTelegramConfig`;預設路徑用 `toolDataPath('tasks', 'project-todos.json')`
- `docs/tasks/api.md`(新增端點要寫進去)
- 掃到的任務**不進資料庫**:每次請求現讀檔案、整份重建,不建表、不改 schema

## 可以改的檔案

- `src/modules/tasks/lib/projectTodos.ts`(新):`parseProjectTodos` 與型別;純函式,不碰檔案系統
- `src/modules/tasks/server/projectTodos.ts`(新):`discoverProjectTodoSources`、`loadProjectTodosConfig`、讀單一來源並解析、移除手動路徑
- `src/modules/tasks/server/errors.ts`(需要新錯誤類別時)
- `src/app/api/tasks/project-todos/**`(新)
- `docs/tasks/api.md`

## 不能改的檔案

- 兩支測試(見下)、`docs/tasks/decisions.md`、`docs/tasks/project-todos-format.md`
- `src/modules/tasks/db/`(schema、migration)、`src/modules/tasks/components/`、`src/app/tasks/`

## 測試(主線提供)

- `src/modules/tasks/lib/projectTodos.test.ts`:解析規則(型別名、欄位、`reason` 代碼都由測試定義)
- `src/modules/tasks/server/projectTodos.test.ts`:找檔案與讀設定。`path` 用 `path.resolve` 正規化,**不要用 `realpath`**(macOS 的暫存目錄經過 symlink,會跟測試期望的路徑不同)

## 計畫裡要提出的設計(主線確認後才寫)

1. **專案的 id**:不進資料庫,但網址要用(`?view=project&project=<id>` 之類)。同一個路徑每次掃描要得到同一個 id、URL 安全、同名不同路徑不衝突。提出做法與理由
2. **端點清單**:至少要能 (a) 列出所有專案(含 `missing`、`origin`;沒有設定檔時前端要能分辨「沒設定」和「有設定但掃不到」);(b) 取單一專案的分組、任務、`issues`;(c) 給「今天 / 未來 7 天」用的、所有專案中有日期且未完成的任務與子任務(子任務要附母任務標題;篩選條件與一般任務相同、含逾期,§6l)。(c) 要在伺服器端篩好還是回全部讓前端篩,提出取捨
3. **移除**:手動列的路徑檔案消失時,前端有「移除」(§6l)——這是改寫設定檔 `files` 陣列。提出端點與寫檔方式;自動找到的來源不能移除(回什麼錯誤)
4. 設定檔不合法、讀檔失敗時各回什麼狀態碼(照 `CLAUDE.md` 的錯誤契約,只用三種錯誤碼)

## 完成條件

- `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 全過
- 兩支主線測試不改動、全過
- `docs/tasks/api.md` 寫了新端點
- route handler 只解析請求、呼叫 `server/`、回 JSON(`CLAUDE.md` 紀律 1);瀏覽器與 `curl` 實測由主線做,你不用

## 實作計畫(Gemini 先填,等主線確認)

### 設計提案（對應「計畫裡要提出的設計」四題）

1. **專案的 `id`**
   - **做法**：對 `path.resolve(filePath)` 正規化後的絕對路徑計算 SHA-256，取 `base64url` 編碼的前 12 個字元（僅含 `A-Za-z0-9_-`）。
   - **理由**：
     - 同一路徑每次掃描結果完全相同（deterministic），不依賴掃描順序或資料庫。
     - `base64url` 不含 `/`、`+`、`=` 等字元，可直接放進網址（`?view=project&project=<id>`）與 API 路徑，不需 percent-encoding。
     - 以完整正規化路徑雜湊，同名但不同路徑的專案（如兩個不同目錄下的 `OB_alpha/待辦.md`）不會衝突；12 字元（72 bits）在個人工具規模下碰撞機率趨近於零。

2. **端點清單與 `(c)` 的篩選取捨**
   - **`GET /api/tasks/project-todos`**：列出所有專案來源。回傳 `{ configured: boolean, projects: ProjectTodoSource[] }`（每筆含 `id`、`name`、`path`、`origin`、`missing`）。
     - 設定檔不存在時回 `{ configured: false, projects: [] }`；有設定檔但掃不到任何檔案時回 `{ configured: true, projects: [] }`，讓前端能明確區分「沒設定（左欄不顯示專案區塊）」與「有設定但無專案」。此端點只探測路徑與存在性，不讀取各 `待辦.md` 內容。
   - **`GET /api/tasks/project-todos/:id`**：取得單一專案的詳情。回傳 `{ project: ProjectTodoSource, groups: ProjectTodoGroup[], issues: ProjectTodoIssue[] }`。
     - 若來源 `missing === true`，回傳 `200` 與空 `groups: []`、`issues: []`，讓前端顯示「找不到檔案」與「移除」按鈕（`origin === 'manual'` 時）。
     - `:id` 格式不符（非 12 碼 `base64url`）由 route handler 回 `400 VALIDATION_FAILED`；設定檔不存在或找不到對應 `id` 回 `404 NOT_FOUND`。
   - **`GET /api/tasks/project-todos/due?scope=today|next7`**：取得「今天 / 未來 7 天」用的專案待辦項目。回傳 `{ configured: boolean, items: ProjectTodoDueItem[] }`，每筆含 `{ projectId, projectName, line, title, dueDate, priority, isSubtask, parentTitle }`。
     - 篩選條件：`done === false`、`dueDate !== null` 且 `dueDate <= until`（含逾期；`today` 為 `localDate(new Date())`，`next7` 為 `addDays(today, 6)`）。母任務已完成（`[x]`）但子任務未完成（`[ ]`）且有日期者，子任務照樣納入（附 `parentTitle`）；已完成（`[x]`）的任務與子任務不納入。
     - 排序：依 `dueDate` 升冪，同日期依專案順序與行號升冪。`scope` 缺少或非 `today`/`next7` 時由 route handler 回 `400 VALIDATION_FAILED`。
   - **`(c)` 伺服器端篩選 vs 前端全拿後篩選的取捨**：
     - 採用**伺服器端依 `?scope=today|next7` 篩選**。
     - **理由**：(1) 避免把所有專案中無截止日、已完成或遠期未到期的大量任務一次序列化送往前端，payload 最小；(2) 與 §6l「每次請求現讀檔案」及現有 `lib/date.ts` 的 `localDate` / `addDays` 一致，前端不需重複實作日期上限判斷；(3) 缺點僅是從「今天」切到「未來 7 天」時多打一次 API，但在專案待辦唯讀且檔案少的場景下可忽略不計。

3. **移除手動路徑（`DELETE /api/tasks/project-todos/:id`）**
   - **端點**：`DELETE /api/tasks/project-todos/:id`（成功回 `204 No Content`）。
   - **行為**：
     - `:id` 格式不符回 `400 VALIDATION_FAILED`；設定檔不存在或找不到對應專案回 `404 NOT_FOUND`。
     - 若找到的來源 `origin === 'auto'`：自動探測的來源不可移除，在 `server/` 丟出 `ValidationError({ id: 'cannot_remove_auto' })`，由 `handleError` 回 **`400 VALIDATION_FAILED`**（遵守 `CLAUDE.md` 只用三種錯誤碼的契約）。
     - 若 `origin === 'manual'`：從 `config.files` 過濾掉 `path.resolve(entry) === source.path` 的項目，保留 `roots` 與其餘 `files`。
   - **寫檔方式**：採用同目錄暫存檔 + 原子更名（寫入 `${configPath}.${process.pid}.${Date.now()}.tmp`，格式為 `JSON.stringify(nextConfig, null, 2) + '\n'`，再 `renameSync` 覆蓋 `configPath`；失敗時清理暫存檔），避免寫入中斷導致設定檔毀損。

4. **設定檔不合法、讀檔失敗的狀態碼（依 `CLAUDE.md` 錯誤契約）**
   - **設定檔不合法**（JSON 語法錯、非物件、`roots`/`files` 型別錯或含非字串、含相對路徑或 `~`）：屬於伺服器端本機設定檔損毀或配置錯誤，並非此次 HTTP 請求的輸入驗證失敗；在 `server/` 丟出不繼承 `ValidationErrorBase` / `NotFoundErrorBase` 的 `ProjectTodosConfigError`，由 `handleError` 統一記錄 `console.error` 並回 **`500 INTERNAL_ERROR`**。
   - **讀檔 / 寫檔失敗**（讀取 `project-todos.json` 發生 `ENOENT` 以外的 I/O 錯誤、讀取存在的 `待辦.md` 發生 `EACCES`/`EISDIR` 等 I/O 錯誤、或 `DELETE` 原子寫回失敗）：同屬伺服器端 I/O 異常，丟出一般 `Error`（或 `ProjectTodosIoError`），由 `handleError` 回 **`500 INTERNAL_ERROR`**。
   - （註：`project-todos.json` 的 `ENOENT` 回 `null` 視為未設定；`待辦.md` 的 `ENOENT` 依 §6l 處理：自動來源略過、手動來源標 `missing: true`，均不視為錯誤。）

### 修改檔案與實作步驟

1. **`src/modules/tasks/lib/projectTodos.ts`（新）**
   - 宣告並匯出型別：`ProjectTodoPriority`（`1 | 3 | 5`）、`ProjectTodoSubtask`、`ProjectTodoTask`、`ProjectTodoGroup`、`ProjectTodoIssueKind`、`ProjectTodoIssueReason`、`ProjectTodoIssue`、`ProjectTodosParseResult`、`ProjectTodoOrigin`（`'auto' | 'manual'`）、`ProjectTodoSource`、`ProjectTodoDueItem`。
   - 實作純函式 `parseProjectTodos(text: string): ProjectTodosParseResult`（支援 `\r\n` 與 `\n` 換行）：
     - 依序掃描每一行（行號從 1 起算），嚴格對照 `docs/tasks/project-todos-format.md` 與 `projectTodos.test.ts` 的 11 種 `error` reason 與 `done_parent_open_subtask` 警告。
     - 第一個合法 `## <name>` 之前的任何非空行（含 `#`、說明文字、一般清單）略過；但若出現任務/子任務行（`- [ ]` 等）仍依測試規格報 `task_before_group`（且不建立群組）。
     - 欄位解析只從行尾往回拆解 `📅 YYYY-MM-DD`（驗證實際日曆日存在性，例如排除 `02-30`、`13-40`）與 `⏫`/`🔼`/`🔽`，檢查必須有空白與標題隔開、不重複、不殘留在標題中間、標題 trim 後不為空。
     - 確保每行最多回報一個錯誤、問題依行號排序、跳過無效母任務後底下的子任務報 `orphan_subtask`、子任務不跨 `##` 分組。

2. **`src/modules/tasks/server/errors.ts`（擴充）**
   - 新增 `ProjectTodoNotFoundError extends NotFoundErrorBase`（因平台基底 `NotFoundErrorBase` 建構子第二參數為 `number`，傳入 `0` 並保留 `projectId: string` 屬性），讓 `handleError` 正確對映成 `404 NOT_FOUND`。
   - 新增 `ProjectTodosConfigError extends Error`（不繼承平台基底，由 `handleError` 映成 `500 INTERNAL_ERROR`）。

3. **`src/modules/tasks/server/projectTodos.ts`（新）**
   - `defaultProjectTodosConfigPath()`：回傳 `toolDataPath('tasks', 'project-todos.json')`。
   - `loadProjectTodosConfig(configPath = defaultProjectTodosConfigPath())`：不存在（`ENOENT`）回 `null`；讀取失敗或 JSON/結構/絕對路徑（`!path.isAbsolute(p)`，含 `~`）不合法時丟出 `ProjectTodosConfigError`（參考 `src/platform/notify/telegram.ts`）。
   - `discoverProjectTodoSources(config)`：
     - 用 `path.resolve` 正規化路徑（不用 `realpath`）。
     - 掃描 `roots` 下一層 `<root>/<project>/OB_*/待辦.md`，不存在的 `root` 略過。
     - 合併 `files` 手動路徑（所在資料夾為 `OB_*` 時清單名取上一層資料夾名，否則取所在資料夾名；不存在標 `missing: true`）。
     - 同路徑同時出現在自動與手動時去重並標 `origin: 'manual'`；依 `name` 升冪、同名依 `path` 升冪排序；為每筆計算 `id`。
   - `listProjectTodoSources(configPath?)`：回傳 `{ configured: boolean, projects: ProjectTodoSource[] }`。
   - `getProjectTodoDetail(projectId, configPath?)`：讀取單一來源並呼叫 `parseProjectTodos`；找不到回 `ProjectTodoNotFoundError`，`missing: true` 回空 `groups`/`issues`。
   - `listDueProjectTodos(scope: 'today' | 'next7', now = new Date(), configPath?)`：讀取所有未 `missing` 來源並篩選有日期且未完成的任務與子任務。
   - `removeManualProjectTodoSource(projectId, configPath?)`：驗證非 `auto`（否則丟 `ValidationError({ id: 'cannot_remove_auto' })`），過濾 `files` 後原子寫回設定檔。

4. **`src/app/api/tasks/project-todos/`（新 route handlers）**
   - `route.ts`：`GET` 呼叫 `listProjectTodoSources()`。
   - `[id]/route.ts`：`GET` 驗證 `id` 格式後呼叫 `getProjectTodoDetail(id)`；`DELETE` 驗證 `id` 格式後呼叫 `removeManualProjectTodoSource(id)` 回 `204`。
   - `due/route.ts`：`GET` 驗證 query `scope` 為 `'today' | 'next7'` 後呼叫 `listDueProjectTodos(scope)`。
   - 全部使用 `src/app/api/_lib/http.ts` 的 `errorResponse`、`handleError`，不寫業務邏輯。

5. **`docs/tasks/api.md`（更新）**
   - 在端點表格補上 `/api/tasks/project-todos`、`/api/tasks/project-todos/:id`（GET/DELETE）、`/api/tasks/project-todos/due?scope=today|next7` 的說明。

6. **驗證**
   - 依序執行 `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test`，確認兩支主線測試未改動且全數通過。

## 主線審查(計畫)

計畫通過,照下列四點修改後實作;沒提到的部分照上面的計畫。

1. **「今天 / 未來 7 天」改成前端篩選。** 不做 `due?scope=`;改成 `GET /api/tasks/project-todos/dated`,回傳所有專案中**未完成、有日期**的任務與子任務(`ProjectTodoDueItem` 照計畫的欄位,排序照計畫)。篩選寫成 `lib/projectTodos.ts` 的純函式 `filterProjectTodosByScope(items, scope: 'today' | 'next7', today: string)`,比較條件與 `lib/views.ts` 的 `filterByScope` 相同(`dueDate <= today`、`dueDate <= addDays(today, 6)`,含逾期);前端之後用 `useToday` 的日期呼叫。理由:現有視圖都在前端用 `useToday` 篩,伺服器另算一份會讓「條件與一般任務相同」靠兩份程式碼同步,跨午夜時也會跟一般任務不一致。你為這支函式補測試(`lib/projectTodos.filter.test.ts`,新檔),涵蓋逾期、今天、第 6 天、第 7 天的邊界
2. **找不到專案:放寬平台基底,不傳 `0`。** `src/platform/errors.ts` 的 `NotFoundErrorBase.id` 改成 `number | string`(`http.ts` 不讀 `id`);`ProjectTodoNotFoundError` 直接傳專案 id。`tsc` 要確認 finance 沒受影響
3. **移除:手動來源不論檔案在不在都可以移除**(照計畫);自動來源回 400 照計畫
4. **網址 id 格式不對:route handler 直接用 `errorResponse` 回 `400` 與 `{ projectId: 'invalid' }`**,不改 `src/app/api/_lib/http.ts` 的 `INVALID_ID_MESSAGES`

「可以改的檔案」因此追加:`src/platform/errors.ts`(只改上面第 2 點)、`src/modules/tasks/lib/projectTodos.filter.test.ts`(新)。

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
  - `src/platform/errors.ts`: 將 `NotFoundErrorBase.id` 型別放寬為 `number | string`。
  - `src/modules/tasks/server/errors.ts`: 新增 `ProjectTodoNotFoundError`（直接傳入專案 `id`）與 `ProjectTodosConfigError`（不繼承平台基底，由 `handleError` 映成 500）。
  - `src/modules/tasks/lib/projectTodos.ts`: 新增 `parseProjectTodos`、`filterProjectTodosByScope` 與相關型別（含 `⏫`/`🔼`/`🔽`、`📅 YYYY-MM-DD`、行尾解析與 12 種 issue 處理）。
  - `src/modules/tasks/lib/projectTodos.filter.test.ts`: 為 `filterProjectTodosByScope` 補齊逾期、今天、第 6 天與第 7 天的邊界測試。
  - `src/modules/tasks/server/projectTodos.ts`: 新增 `loadProjectTodosConfig`、`discoverProjectTodoSources`、`listProjectTodoSources`、`getProjectTodoDetail`、`listDatedProjectTodos`、`removeManualProjectTodoSource`。
  - `src/app/api/tasks/project-todos/route.ts`: 新增 `GET /api/tasks/project-todos`。
  - `src/app/api/tasks/project-todos/dated/route.ts`: 新增 `GET /api/tasks/project-todos/dated`。
  - `src/app/api/tasks/project-todos/[id]/route.ts`: 新增 `GET` 與 `DELETE /api/tasks/project-todos/:id`（格式不符直接回 400 與 `{ projectId: 'invalid' }`）。
  - `docs/tasks/api.md`: 補上上述 4 個端點說明。
- 沒做什麼、為什麼:
  - 未做 `due?scope=` 端點與 `http.ts` 修改（依主線審查第 1、4 點改為 `dated` 端點與 route 內直接驗證）。
  - 未做前端元件與瀏覽器 / `curl` 實測（依卡片範圍由下一張卡與主線處理）。
- 每個完成條件怎麼驗證的:
  - `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 皆於最後一次修改後執行並全部通過（846/846 測試通過）。
  - `git status` 與 `git diff --stat` 確認兩支主線測試未改動，且僅修改允許清單內的檔案。
  - `docs/tasks/api.md` 已補入新端點；route handler 僅解析請求、呼叫 `server/` 與回傳 JSON。
- 最可能出錯的地方:
  - `src/app/api/tasks/project-todos/` 的 route handler 尚未經過 `curl` / Next.js 實際 HTTP 請求實測（尤其是 `DELETE` 原子寫回與 400/404/500 回應格式）。
  - `parseProjectTodos` 若遇非標準空白或特殊 Unicode 標題字元，可能與日後實際 `OB_*/待辦.md` 檔案有未覆蓋到的邊界。
- 疑問:
  - 無。
