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

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
