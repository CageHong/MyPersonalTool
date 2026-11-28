# tasks-project-todos-ui

**先擬計畫。** 分支 `gemini/tasks-project-todos-ui`(已從 main 開好)。

## 目標

專案待辦掃描第一版(唯讀)的前端,外加列表端點的一個小擴充。規格是 `docs/tasks/decisions.md` §6l 全節(含 2026-11-28 定案與 UI 五列)。後端已在 main(`/api/tasks/project-todos*`,見 `docs/tasks/api.md`)。

## 背景(相關規則、文件)

- `docs/tasks/decisions.md` §6l;`docs/tasks/project-todos-format.md`(issue 的 `reason` 代碼對照)
- `docs/tasks/ui/lists.md`(左欄結構;「已歸檔唯讀」是唯讀清單的前例)、`docs/tasks/ui/layout.md`(網址狀態、分組呈現 §6d)
- `.claude/rules/tasks.md` 的前端規則(資料走 HTTP、錯誤訊息中文、停用樣式延遲)
- 型別與篩選函式:`src/modules/tasks/lib/projectTodos.ts`(`filterProjectTodosByScope` 已有測試)

## 要做的事

1. **後端小擴充**:`GET /api/tasks/project-todos` 每筆專案加 `openCount`(未完成的最外層任務數,不含子任務;`missing` 時 0)與 `issueCount`(錯誤 + 警告數;`missing` 時 0)。需要解析每份檔案;邏輯寫在 `server/projectTodos.ts`,補測試
2. **網址**:`?view=project&project=<id>`;`Selection` 加一種 `{ kind: 'project'; projectId: string }`;專案不存在時回預設視圖(同自訂清單)。補 `lib/lists.test.ts` 的測試
3. **左欄**:「專案」區塊固定在清單區下方(`lists.md` 第 3 項之後),`configured: false` 時整個區塊不出現;每列顯示專案名、`openCount`(0 不顯示)、`issueCount > 0` 時的警告標記;`missing` 的列標「找不到檔案」。不能拖曳、沒有 `⋯` 與右鍵選單
4. **中欄(專案清單)**:打開時抓 `GET /api/tasks/project-todos/:id`,標題旁加「同步」按鈕(重抓)。頂端列出 issues(「第 N 行:<中文原因>」;警告與錯誤視覺上區分)。依 `##` 分組顯示(沿用中欄分組的呈現),組內照檔案順序;子任務縮排顯示在母任務下;`[x]` 留在原分組、顯示已勾選。唯讀:沒有新增列,勾選框不可點(比照已歸檔清單)。`missing` 時顯示「找不到檔案」、檔案路徑、「移除」按鈕(`ConfirmDialog` 確認後 `DELETE`,成功後重抓左欄並回預設視圖)
5. **右欄**:點專案清單的任務或子任務 → 唯讀詳情(標題、截止日、優先級、子任務、檔案路徑與行號);不可編輯、沒有刪除。選取狀態放網址
6. **今天 / 未來 7 天**:抓 `GET /api/tasks/project-todos/dated`,用 `useToday` 的日期呼叫 `filterProjectTodosByScope`;在中欄最後另收一組「專案」,不受中欄分組與排序設定影響;每列唯讀,子任務旁小字標母任務標題,點擊跳到該專案清單。左欄「今天 / 未來 7 天」的計數**不含**這些項目。`configured: false` 時不抓、不顯示
7. **錯誤訊息**:issue 的 `reason` 代碼與 API 錯誤都轉中文(`lib/errors.ts` 或 `lib/projectTodos.ts`,計畫裡選一處並說理由),對不到的代碼有中文 fallback
8. **文件**:`docs/tasks/ui/` 新增 `project-todos.md`(或併入 `lists.md`,計畫裡提),寫畫面行為

## 可以改的檔案

- `src/modules/tasks/components/**`、`src/app/tasks/**`
- `src/modules/tasks/lib/lists.ts`、`lib/lists.test.ts`、`lib/errors.ts`、`lib/projectTodos.ts`(只加型別與前端用的純函式,不改 `parseProjectTodos` 的行為)
- `src/modules/tasks/server/projectTodos.ts`、`server/projectTodos.test.ts`(只為第 1 點**新增**測試,不改既有測試)
- `src/app/api/tasks/project-todos/route.ts`
- `src/app/globals.css`(只加語意層 `--color-*`,不加色票)
- `docs/tasks/ui/**`、`docs/tasks/api.md`

## 不能改的檔案

- `docs/tasks/decisions.md`、`docs/tasks/project-todos-format.md`
- `src/modules/tasks/db/`、`lib/projectTodos.test.ts`、`lib/projectTodos.filter.test.ts`
- 其他 route handler

## 計畫裡要提出的

1. 元件怎麼拆:專案清單沿用 `TaskList` / `TaskDetail` 加唯讀分支,還是另做元件?取捨(唯讀清單的前例是已歸檔,但專案任務不是 `Task` 型別、沒有數字 id)
2. 右欄選取的網址參數(專案任務沒有 id,用行號?)與同步後行號改變時的處理
3. 左欄與今天 / 未來 7 天何時抓專案資料(頁面載入、切換視圖、同步按鈕),與現有的「寫入後重抓」有沒有互動
4. 第 7 點的錯誤訊息放哪

## 完成條件

- `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 全過;既有測試不改
- 新的純函式(selection、計數)有測試
- 樣式只用語意層變數(`CLAUDE.md` 樣式規則)
- 瀏覽器實測由使用者在沙盒 `http://localhost:3099/tasks` 做;沙盒 `../personal-tools-data/tasks/project-todos.json` 已指向虛構專案(含格式錯誤、找不到檔案、母任務已勾子任務未勾的案例),不要改這份設定檔

## 實作計畫(Gemini 先填,等主線確認)

### 對「計畫裡要提出的」四題的回答

1. **元件怎麼拆**:
   - **選擇**:專案清單與詳情另做獨立元件 `ProjectTodoList`、`ProjectTodoList.module.css` 與 `ProjectTodoDetail`、`ProjectTodoDetail.module.css`(比照 `TrashList` / `TrashDetail` 與 `HabitList` / `HabitDetail`),在 `ThreeColumnLayout` 依 `selection.kind === 'project'` 切換。
   - **取捨**:`TaskList` 深度綁定 `Task[]`、`Section[]`、`ViewSettings`、`NewTaskForm`、`TaskContextMenu` 與數字 `id` 的退場動畫(`useLayoutEffect`);`TaskDetail` 深度綁定 `Task` 可編輯欄位、checklist、重複規則、提醒、置頂與刪除。雖然「已歸檔清單」用 `TaskList` / `TaskDetail` 的 `archived` / `readOnly` 分支,但已歸檔任務本質仍是 `Task` 型別。專案任務沒有數字 `id`、有巢狀一層子任務、頂端需列 issues、`missing` 時有專屬的「找不到檔案 + 路徑 + 移除」畫面、標題旁有「同步」按鈕且沒有分組/排序選單,硬塞進 `TaskList` / `TaskDetail` 會讓兩個元件充斥型別轉換與條件分支。另做獨立元件能維持職責單純。
   - **「今天 / 未來 7 天」的「專案」組**:在 `TaskList` 擴充可選 prop `projectSection?: ReactNode`(比照現有的 `habitBlock?: ReactNode`),於所有一般任務區塊(含退場列)之後渲染,不受 `arrangeTasks` 的分組與排序設定影響。由 `ThreeColumnLayout` 在 `view === 'today' || view === 'next7'` 且 `configured === true` 且篩選後有項目時組出唯讀的 `ProjectDueSection` 傳入。

2. **右欄選取的網址參數與同步後行號改變的處理**:
   - **網址參數**:使用 `?view=project&project=<id>&line=<line>`。`line` 為 1-based 正整數(同一份 `待辦.md` 內每個任務與子任務各自佔一行,`(projectId, line)` 可唯一識別)。點「今天 / 未來 7 天」裡的專案項目時,導向 `?view=project&project=<projectId>&line=<line>`,直接切到該專案清單並打開右欄詳情。
   - **同步後行號改變的處理**:不以標題猜測比對(符合 `decisions.md` §6l「每次掃描整份重建,不配 ID」)。比照 `ThreeColumnLayout` 現有的 `selectedTask` 網址清理 `useEffect`:等 `projectDetailLoading === false` 且已載入對應 `projectId` 的資料後,從 `groups` 的所有任務與子任務尋找 `line === selectedLine`;若找不到(例如同步後行號位移、項目被刪、或變成 `missing`),以 `replaceParams((p) => p.delete('line'))` 清掉 `line`,右欄回到「未選取項目」空狀態。`ProjectTodoDetail` 以 `key={selectedItem ? `${project.id}:${selectedItem.line}` : 'empty'}` 掛載。

3. **左欄與今天 / 未來 7 天何時抓專案資料,與「寫入後重抓」的互動**:
   - **左欄(`GET /api/tasks/project-todos`)**:頁面初次載入時抓一次(與 `refetch` / `refetchLists` / `refetchHabits` 平行)。之後只在兩個時機重抓:(1) 在專案清單按「同步」按鈕時(與 `GET /api/tasks/project-todos/:id` 一起重抓,同步更新左欄 `openCount` / `issueCount` / `missing`);(2) 移除 `missing` 手動來源(`DELETE /api/tasks/project-todos/:id`)成功後重抓。
   - **中欄專案清單(`GET /api/tasks/project-todos/:id`)**:切進 `selection.kind === 'project'` 或 `projectId` 改變時抓取(比照 `trash` 使用 `useEffect` + `AbortController` 避免快速切換競態),以及按「同步」按鈕時重抓。
   - **今天 / 未來 7 天(`GET /api/tasks/project-todos/dated`)**:僅在 `projectConfigured === true` 且目前位於 `view === 'today' || view === 'next7'` 時抓取(同樣使用 `AbortController`,切入視圖時拿到最新檔案狀態;`configured: false` 時不抓、不顯示)。
   - **與現有「寫入後重抓」的互動**:一般任務、清單、習慣、提醒的 `mutate()` 不會改變外部 `待辦.md` 檔案,因此**不**重抓任何 `/api/tasks/project-todos*`。唯一寫入設定檔的 `DELETE /api/tasks/project-todos/:id` 透過獨立的 `enqueue` 執行(不重抓 `tasks` / `lists`),成功後重抓 `GET /api/tasks/project-todos` 並將網址切回預設視圖(`open`)。

4. **第 7 點的錯誤訊息放哪**:
   - **放在 `src/modules/tasks/lib/errors.ts`**。
   - **理由**:符合 `.claude/rules/tasks.md`「錯誤代碼在 `src/modules/tasks/lib/errors.ts` 轉成中文,對應不到的代碼也要有中文 fallback」;現有所有資源(`checklistItemMessage`、`listMessage`、`trashMessage` 等)的錯誤文案都集中在此檔。在 `errors.ts` 新增 `projectTodoMessage(code: GeneralCode)` 與 `projectTodoIssueMessage(reason: ProjectTodoIssueReason | string)`(對應 12 種 `reason` 並附中文 fallback),可讓 `lib/projectTodos.ts` 保持純粹的型別與解析/篩選邏輯,不混入 UI 文案。

---

### 要改的檔案與實作步驟

1. **型別與後端列表計數擴充**:
   - `src/modules/tasks/lib/projectTodos.ts`:新增 `ProjectTodoSummary = ProjectTodoSource & { openCount: number; issueCount: number }`、`ProjectTodoDetailResponse`、`ProjectTodosListResponse`、`ProjectTodoDatedResponse` 等共用型別,以及從 `groups` 依行號查找任務/子任務的純函式 `findProjectTodoByLine`。(不改 `parseProjectTodos` 与 `filterProjectTodosByScope`)
   - `src/modules/tasks/server/projectTodos.ts`:擴充 `listProjectTodoSources()` 回傳 `projects: ProjectTodoSummary[]`,對非 `missing` 的檔案呼叫 `readFileSync` + `parseProjectTodos`,計算 `openCount`(最外層 `!task.done` 的數量,不含子任務)與 `issueCount`(`issues.length`);`missing` 時兩者皆為 `0`。不改動 `discoverProjectTodoSources` 的回傳型別與行為,確保既有測試不受影響。
   - `src/modules/tasks/server/projectTodos.test.ts`:為 `listProjectTodoSources` **新增**測試(驗證 `openCount` 不含子任務、`issueCount` 含錯誤與警告、`missing` 時皆為 `0`、`configured: false` 時回空陣列)。

2. **網址與 Selection 解析**:
   - `src/modules/tasks/lib/lists.ts`:`Selection` 新增 `{ kind: 'project'; projectId: string }`。`parseSelection` 支援 `?view=project&project=<id>`(`project` 需符合 `/^[A-Za-z0-9_-]{12}$/`,無效或缺少時回 `{ kind: 'view', view: DEFAULT_VIEW }`)。新增 `resolveProjectSelection(selection, projects, configured)`(或整合於 `resolveSelection`):`configured === false` 或 `projectId` 不在 `projects` 裡時回 `{ kind: 'view', view: DEFAULT_VIEW }`。`selectionListKey` 在 `selection.kind === 'project'` 時回 `null`。`newTaskDefaults` 補上 `project` 分支(回 `{ dueDate: null, listId: null }`)。
   - `src/modules/tasks/lib/lists.test.ts`:新增 `parseSelection` 與 `resolveSelection` 針對 `project` 模式的測試。

3. **錯誤與 Issue 訊息轉中文**:
   - `src/modules/tasks/lib/errors.ts`:新增 `projectTodoMessage(code: GeneralCode)`(404 提示找不到專案待辦)與 `projectTodoIssueMessage(reason: string)`(轉譯 12 種 `ProjectTodoIssueReason` 並提供中文 fallback)。

4. **樣式語意變數**:
   - `src/app/globals.css`:在狀態區新增語意變數 `--color-warning-text: var(--palette-amber);`(不新增色票),供警告級 issue 與左欄警告標記使用。

5. **左欄「專案」區塊**:
   - `src/modules/tasks/components/CategoryColumn.tsx`、`CategoryColumn.module.css`:接收 `projectTodosConfigured: boolean` 與 `projectTodos: ProjectTodoSummary[]`。當 `projectTodosConfigured` 為 `true` 時,在清單區分隔線與「習慣」之前(或依 `lists.md` 第 3 項之後、「習慣」之前)渲染獨立的「專案」區塊(有專案或即使空陣列?依決策 `configured: false` 才不出現,其餘顯示區塊標題與列表)。每列為一般 `<button>`,不可拖曳、無 `⋯` 與右鍵選單;顯示專案名稱、`openCount`(0 不顯示)、`issueCount > 0` 時的警告標記(`!`)、`missing` 時標「找不到檔案」。

6. **中欄「專案清單」與右欄「唯讀詳情」**:
   - 新增 `src/modules/tasks/components/ProjectTodoList.tsx` & `.module.css`:
     - 頂端工具列:`leftToggle`、專案名稱、`rightToggle`,標題旁有「同步」按鈕(點擊重抓 `:id` 與列表)。
     - 若 `project.missing`:顯示「找不到檔案」、檔案完整路徑(`project.path`);若 `project.origin === 'manual'`,顯示「移除」按鈕,經 `ConfirmDialog` 確認後送 `DELETE /api/tasks/project-todos/:id`,成功後重抓左欄並切回預設視圖(`open`)。
     - 若有 `issues`:頂端列出「第 N 行:<中文原因>」,以 `--color-error-text` / `--color-warning-text` 區分 `error` 與 `warning`。
     - 依 `groups` 分組顯示(區塊標題為 `group.name` 加任務數),組內照檔案順序;每個任務列唯讀(無新增列、勾選框僅顯示完成狀態與優先級框線且不可點),子任務縮排顯示於母任務下,`[x]` 留在原分組顯示已勾選。點任務或子任務列皆選取對應 `line` 寫入網址。
   - 新增 `src/modules/tasks/components/ProjectTodoDetail.tsx` & `.module.css`:
     - 未選取時顯示空狀態;選取時唯讀顯示:標題(含完成刪除線)、若為子任務則標示所屬母任務標題、截止日(借用 `formatListDate`)、優先級(借用 `priorityLevel`)、若為母任務且有子任務則列出唯讀子任務清單、檔案路徑與行號(`path:line`)。無編輯框、無刪除鈕。

7. **「今天 / 未來 7 天」整合與 `ThreeColumnLayout` 串接**:
   - `src/modules/tasks/components/TaskList.tsx`:新增 `projectSection?: ReactNode`,畫在所有 `blocks` 之後。
   - `src/modules/tasks/components/ProjectDueSection.tsx` & `.module.css`:在 `view === 'today' || view === 'next7'` 且 `projectConfigured` 且 `filterProjectTodosByScope(datedProjectTodos, view, today)` 非空時渲染「專案」分組(標題「專案」+ 筆數),每列唯讀顯示勾選框外觀(不可點)、優先級色框、標題、若 `isSubtask` 旁小字標母任務標題、專案名與截止日;點擊導向 `?view=project&project=<projectId>&line=<line>`。左欄「今天 / 未來 7 天」計數(`sidebarCounts`)不改動,維持不含專案項目。
   - `src/modules/tasks/components/ThreeColumnLayout.tsx`:整合 `projectTodos`、`projectDetail`、`datedProjectTodos` 三組 fetch 與狀態、網址 `line` 清理 `useEffect`、中欄/右欄切換分支(`selection.kind === 'project'`)、以及 `handleSyncProjectTodo` 與 `handleRemoveProjectTodo`。

8. **文件更新**:
   - 新增 `docs/tasks/ui/project-todos.md`:記錄專案待辦 UI 的左欄、中欄、右欄、issues 顯示、missing 移除流程、以及「今天 / 未來 7 天」專案分組行為。
   - 更新 `docs/tasks/api.md`:在 `GET /api/tasks/project-todos` 說明補上 `openCount` 與 `issueCount`。

### 驗證方式
- 實作完成後依序執行:`npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test`,確認全數通過且既有測試未修改。

## 主線審查(計畫)

計畫通過,照下列幾點修改後實作;沒提到的部分照上面的計畫。

1. **抓單一專案時也重抓左欄。** 每次抓 `GET /api/tasks/project-todos/:id`(切進專案清單、換專案、同步)都一併重抓 `GET /api/tasks/project-todos`,讓左欄的 `openCount`、警告標記、`missing` 與中欄看到的檔案內容一致(使用者可能在 Obsidian 改完檔案才切回來)
2. **今天 / 未來 7 天只有專案項目時,不顯示空狀態。** 「專案」組有項目時,中欄不顯示「這個檢視目前沒有任務」;兩者都沒有時照舊顯示
3. **有設定、但一個專案都沒找到:** 左欄照樣顯示「專案」標題,底下一行小字「沒有找到專案待辦」;只有 `configured: false` 時整個區塊不出現
4. **專案 id 的格式只寫一處。** 在 `lib/projectTodos.ts` 匯出 `PROJECT_TODO_ID_PATTERN`(`/^[A-Za-z0-9_-]{12}$/`),`lib/lists.ts` 用它;`[id]/route.ts` 不在可改範圍,維持原狀(主線合併後再改)
5. **文件寫明行號選取的限制:** `docs/tasks/ui/project-todos.md` 寫明「同步後若上方插入或刪除行,`line` 可能指到另一個任務;這是 §6l 不配 ID 的已知限制,做寫回時用區塊 ID 解決」

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
  - `src/modules/tasks/lib/projectTodos.ts`:匯出 `PROJECT_TODO_ID_PATTERN`、補上回應與摘要型別,並新增 `summarizeProjectTodos` 與 `findProjectTodoByLine` 純函式
  - `src/modules/tasks/server/projectTodos.ts`:擴充 `listProjectTodoSources()` 為每筆來源計算 `openCount`(不含子任務)與 `issueCount`(錯誤 + 警告),`missing` 時皆為 0
  - `src/modules/tasks/server/projectTodos.test.ts`:新增 `listProjectTodoSources` 測試(不改既有測試)
  - `src/modules/tasks/lib/lists.ts`:`Selection` 擴充 `project` 分支,支援 `?view=project&project=<id>` 解析(共用 `PROJECT_TODO_ID_PATTERN`)、新增 `resolveProjectSelection`,並補上 `selectionListKey` 與 `newTaskDefaults` 分支
  - `src/modules/tasks/lib/lists.test.ts`:新增 `project` 選取解析與 `resolveProjectSelection` 測試(不改既有測試)
  - `src/modules/tasks/lib/errors.ts`:新增 `projectTodoMessage` 與 12 種 issue reason 的中文對照 `projectTodoIssueMessage`(含中文 fallback)
  - `src/app/globals.css`:在狀態區新增語意層變數 `--color-warning-text: var(--palette-amber);`
  - `src/modules/tasks/components/CategoryColumn.tsx` & `.module.css`:在清單區下方固定渲染「專案」區塊(`configured: false` 隱藏,無專案時顯示「沒有找到專案待辦」),顯示 `openCount`、警告標記與 `missing` 標示,不可拖曳且無管理選單
  - `src/modules/tasks/components/ProjectTodoList.tsx` & `.module.css`:新增專案待辦中欄唯讀清單(標題與「同步」鈕、issues 錯誤/警告區、依 `##` 分組與子任務縮排、`missing` 狀態與手動來源「移除」`ConfirmDialog`)
  - `src/modules/tasks/components/ProjectTodoDetail.tsx` & `.module.css`:新增右欄唯讀詳情(標題、母任務、分組、截止日、優先級、子任務清單、來源路徑與行號)
  - `src/modules/tasks/components/ProjectDueSection.tsx` & `.module.css`、`TaskList.tsx`:新增「今天 / 未來 7 天」最後的唯讀「專案」分組(點擊跳轉該專案清單),且有專案項目時不顯示空狀態
  - `src/modules/tasks/components/ThreeColumnLayout.tsx`:串接專案列表/詳情/到期項目抓取(切入或同步單一專案時同步重抓左欄)、網址 `line` 清理、右欄抽屜與移除流程
  - `docs/tasks/ui/project-todos.md` & `docs/tasks/api.md`:新增專案待辦 UI 規格文件(含行號選取的已知限制)並更新 `GET /api/tasks/project-todos` 回傳欄位說明
- 沒做什麼、為什麼:
  - 瀏覽器實測由使用者在沙盒 `http://localhost:3099/tasks` 進行(未自行啟動 dev server 或操作瀏覽器)
  - 未修改 `src/app/api/tasks/project-todos/[id]/route.ts`(不在可改檔案範圍,照主線審查維持原狀)
- 每個完成條件怎麼驗證的:
  - `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test`:全部執行並通過(852 tests pass, 0 failures;既有測試皆未修改)
  - 新的純函式測試:在 `server/projectTodos.test.ts` 與 `lib/lists.test.ts` 補齊計數與 selection 測試並通過
  - 樣式檢查:所有新增 `.module.css` 僅使用 `globals.css` 語意層變數與設計 token,只在 `globals.css` 新增 `--color-warning-text` 指向既有 `--palette-amber`
- 最可能出錯的地方:
  - `ThreeColumnLayout.tsx` 中 `projectDetailLoading` 與 `selectedProjectLine` 網址清理 `useEffect` 的時序(切換專案或同步後行號位移/失效時清掉 `line`),以及「今天 / 未來 7 天」切進時非同步載入 `datedProjectTodos` 後 `TaskList` 空狀態切換的視覺表現,建議在沙盒實測時重點確認
- 疑問:
  - 無

## 主線審查(實作)

實作與使用者的沙盒實測都通過。只修一件事,**低風險**(不改行為,只改外觀的實作方式):

**唯讀勾選框只留一份。** 現在有三份各自重畫的唯讀勾選框,CSS 都抄自 `Checkbox.module.css`:`ProjectTodoList.tsx` 的 `ReadOnlyCheckbox`、`ProjectDueSection.tsx` 的 `checkbox` span、`ReadOnlyChecklist.tsx` 的 `checkBox`(垃圾桶詳情用)。

1. `Checkbox.tsx` 另外匯出一個只顯示的元件(例如 `CheckboxMark({ checked, tone })`),render `<span aria-hidden="true">`,沿用 `Checkbox.module.css`;CSS 讓勾選樣式同時套在 `.checkbox:checked` 與 `.checkbox.checked`(或等效寫法),不複製規則
2. 三處都改用它,刪掉各自 `.module.css` 裡重複的勾選框規則
3. 外觀不能變:勾選、未勾選、三種優先級顏色都與現在相同(使用者會在沙盒再看一次)

可以改的檔案:`Checkbox.tsx`、`Checkbox.module.css`、`ProjectTodoList.*`、`ProjectDueSection.*`、`ReadOnlyChecklist.*`。完成後照低風險回報(改了哪些檔案、每個一行、`tsc` 與 `lint` 結果),寫在下面「回報(修正)」並 commit。

## 回報(修正)

- 改了哪些檔案:
  - `src/modules/tasks/components/Checkbox.tsx`:新增唯讀勾選記號元件 `CheckboxMark({ checked, tone })`(render `<span aria-hidden="true">`,沿用 `Checkbox.module.css`)
  - `src/modules/tasks/components/Checkbox.module.css`:將勾選樣式同時套用在 `.checkbox:checked` 與 `.checkbox.checked`,並將 `cursor: pointer` 限定在 `input.checkbox`
  - `src/modules/tasks/components/ProjectTodoList.tsx`:移除內部的 `ReadOnlyCheckbox`,改用 `CheckboxMark`
  - `src/modules/tasks/components/ProjectTodoList.module.css`:刪除重複的 `.checkbox`、`.checkboxChecked` 與優先級 tone 樣式規則
  - `src/modules/tasks/components/ProjectDueSection.tsx`:改用 `CheckboxMark` 取代原本手組 class 的 `<span>`
  - `src/modules/tasks/components/ProjectDueSection.module.css`:刪除重複的 `.checkbox` 與優先級 tone 樣式規則
  - `src/modules/tasks/components/ReadOnlyChecklist.tsx`:改用 `CheckboxMark` 取代原本的 `.checkBox` `<span>`
  - `src/modules/tasks/components/ReadOnlyChecklist.module.css`:刪除重複的 `.checkBox` 與 `.checkBoxChecked` 樣式規則
- 驗證結果:
  - `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 全數通過(852 tests pass, 0 fail, 0 skipped)


