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

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
