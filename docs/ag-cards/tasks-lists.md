# tasks-lists(卡 A:自訂清單的資料層、API、視圖篩選)

**先擬計畫。** 高風險(schema、API)。

## 目標
實作 `docs/tasks/decisions.md` §6i 的資料層與 API,以及 `lib/` 的視圖篩選。規則以 §6i 三張表為準(尤其「實作前補定」那張)。**這張卡不做 UI**:左欄清單、新增預設、右欄移動是卡 B。

## 背景(相關規則、文件)
- `docs/tasks/decisions.md` §6i(規格)、§6h(垃圾桶,刪除清單時任務進垃圾桶)、§6a(錯過就跳過)
- `docs/tasks/data-model.md`、`docs/tasks/api.md`
- 參考寫法:`server/checklist.ts` 的 `reorderChecklistItems`(排序的 `mismatch` 驗證)、`server/trash.ts`、`server/recurrence.ts` 的 `stopRule`

## 介面(測試依這些名字寫)
- schema:`taskListFolder`(表 `task_list_folder`:`id`、`name`、`position`、`createdAt`、`updatedAt`)、`taskList`(表 `task_list`:`id`、`name`、`folderId` 可空、`position`、`archivedAt` 可空、`createdAt`、`updatedAt`);`task.listId`、`taskRecurrenceRule.listId`(欄位 `list_id`,可空外鍵,`onDelete: 'set null'`)
- `server/lists.ts`:`listLists()` 回 `{ folders, lists, archived }`(`folders`、`lists` 依 `position`;`lists` 只含未歸檔;`archived` 依 `archivedAt` 新到舊)、`createList({ name, folderId? })`、`updateList(id, { name?, folderId?, archived? })`、`deleteList(id, today)`、`createFolder({ name })`、`updateFolder(id, { name })`、`deleteFolder(id)`、`reorderLists(folderId | null, items: { type: 'list' | 'folder', id }[])`
- `createTask`、`createTasks`、`updateTask` 收 `listId`;`updateRule` 收 `listId`;`createRuleFromTask` 帶入來源任務的 `listId`;規則產生的實例帶規則的 `listId`
- `lib/views.ts`:`ViewId` 加 `inbox`;`filterTasks(tasks, scope, today, archivedListIds)`,`scope` 是 `ViewId` 或 `{ listId: number }`
- `lib/listView.ts`:`isListKey` 接受 `inbox` 與 `list:<正整數>`;沒存過設定時用 `BASE_SETTINGS`
- `lib/tasks.ts` 的 `Task` 加 `listId: number | null`
- 通知:`dueTaskNotifications`、`upcomingTaskNotifications`、每日摘要排除歸檔清單裡的任務
- API(route handler 只解析與呼叫):`GET/POST /api/tasks/lists`、`PATCH/DELETE /api/tasks/lists/[id]`、`PUT /api/tasks/lists/order`(body `{ folderId, items }`)、`POST /api/tasks/list-folders`、`PATCH/DELETE /api/tasks/list-folders/[id]`;既有任務與規則的端點照常轉傳 `listId`
- `ThreeColumnLayout` 只做讓型別通過的最小修改:呼叫 `filterTasks` 時先傳空的 `Set`(歸檔要等卡 B 才有 UI)

## 可以改的檔案
- `src/modules/tasks/db/schema.ts`、`npm run tasks:db:generate` 產生的 migration、`db/migrations.test.ts` 的種子
- `src/modules/tasks/server/`:新增 `lists.ts`;修改 `tasks.ts`、`recurrence.ts`、`notifications.ts`、`listViews.ts`(若需要)
- `src/modules/tasks/lib/`:`views.ts`、`listView.ts`、`tasks.ts`、`errors.ts`(新錯誤代碼的中文)
- `src/app/api/tasks/lists/**`、`src/app/api/tasks/list-folders/**`(新);既有 `src/app/api/tasks/tasks/**`、`recurrence-rules/**` 若轉傳需要
- `src/modules/tasks/components/ThreeColumnLayout.tsx`(只限上面說的最小修改)
- `docs/tasks/data-model.md`、`docs/tasks/api.md`

## 不能改的檔案
- 測試檔(下面列的);其他元件與 CSS;`docs/tasks/decisions.md`;`.claude/rules/`

## 測試(主線提供)
- `src/modules/tasks/server/lists.test.ts`(新):清單與資料夾的 CRUD、排序、歸檔、刪除資料夾、任務的 `listId`、刪除清單(垃圾桶、設定、重複規則)、重複規則與清單
- `src/modules/tasks/server/notifications.test.ts`:`tasks in archived lists` 區塊
- `src/modules/tasks/lib/views.test.ts`:`inbox and custom lists` 區塊;既有兩處 `filterTasks` 呼叫加了第四個參數
- `src/modules/tasks/lib/listView.test.ts`:`list keys for the inbox and custom lists` 區塊

現在這些檔案因為 `./lists` 與新欄位不存在而失敗,是預期的。測試就是規格;覺得測試有錯就停下,寫進回報。

## 完成條件
- `npx next typegen && npx tsc --noEmit && npm run lint && npm test` 全過
- 沙盒資料庫套用 migration(`PERSONAL_TOOLS_DATA_DIR=~/Developer/TT/gemini/personal-tools-data npm run tasks:db:migrate`),既有任務全在收集箱(`list_id` 為空)
- 用 `curl` 對沙盒 dev server 打過每一個新端點一次(含一個 400 與一個 404),結果寫進回報
- `docs/tasks/data-model.md`、`api.md` 已更新

## 實作計畫(標「先擬計畫」時,Gemini 先填,等主線確認)

### 要改的檔案
1. `src/modules/tasks/db/schema.ts`:新增 `taskListFolder`(`task_list_folder`)與 `taskList`(`task_list`)兩張表;在 `task` 與 `taskRecurrenceRule` 新增 `listId`(`list_id`,可空外鍵參考 `task_list.id`,`onDelete: 'set null'`)。
2. `npm run tasks:db:generate` 產生的 migration 檔與 `meta/_journal.json`(不手改)。
3. `src/modules/tasks/db/migrations.test.ts`:在 `SEED` 補上 `task_list_folder`、`task_list` 的測試資料(以及 `task`、`task_recurrence_rule` 的 `list_id`),讓所有表都有種子資料。
4. `src/modules/tasks/lib/tasks.ts`:`Task` 與 `TaskPatch` 加上 `listId: number | null` / `listId?: number | null`。
5. `src/modules/tasks/lib/views.ts`:`ViewId` 與 `VIEWS` 加入 `inbox`(`收集箱`);`filterTasks(tasks, scope, today, archivedListIds)` 支援 `ViewId | { listId: number }`,對智慧檢視(`today`/`next7`/`open`/`done`)排除歸檔清單的任務,對 `inbox` 篩出 `completedAt === null && listId === null`,對 `{ listId }` 篩出該清單的未完成任務(不論是否歸檔)。
6. `src/modules/tasks/lib/listView.ts`:擴充 `ListKey` 與 `isListKey` 支援 `inbox` 與 `list:<正整數>`(`/^list:[1-9]\d*$/`);`listKeyOf` 納入 `inbox`;`defaultSettings` 對 `inbox` 與 `list:*` 回傳 `BASE_SETTINGS`。
7. `src/modules/tasks/lib/errors.ts`:在 `DISPLAY_FIELDS` 與 `FIELD_MESSAGES` 補上 `listId`、`folderId`、`items` 相關錯誤訊息的中文對照。
8. `src/modules/tasks/server/lists.ts`(新增):實作 `listLists`、`createList`、`updateList`、`deleteList`、`createFolder`、`updateFolder`、`deleteFolder`、`reorderLists`。
9. `src/modules/tasks/server/tasks.ts`:`CreateTaskInput`、`UpdateTaskPatch`、`UPDATABLE_KEYS` 加入 `listId`;驗證 `listId` 必須為存在且未歸檔的清單(否則 `listId: 'invalid_value'`);重複實例不可單獨改 `listId`(`listId: 'not_allowed'`)。
10. `src/modules/tasks/server/recurrence.ts`:`createRuleFromTask` 帶入來源任務的 `listId`;`fillRule` 產生實例時帶入規則的 `listId`;`UpdateRuleChanges` 與 `updateRule` 支援驗證與修改 `listId`,變更時將該規則所有未完成且未進垃圾桶的實例(含今天與逾期)一併更新 `listId`,且不重建實例。
11. `src/modules/tasks/server/notifications.ts`:`dueTaskNotifications` 與 `upcomingTaskNotifications` 查詢已歸檔清單 id 集合,傳入 `filterTasks`,並排除歸檔清單內的任務、高優先級任務、任務提醒與規則提醒(含未產生實例的展開)。
12. `src/app/api/tasks/lists/route.ts`(新增):`GET`、`POST`。
13. `src/app/api/tasks/lists/[id]/route.ts`(新增):`PATCH`、`DELETE`(傳入 `localDate(new Date())`)。
14. `src/app/api/tasks/lists/order/route.ts`(新增):`PUT`(轉傳 `folderId` 與 `items` 給 `reorderLists`)。
15. `src/app/api/tasks/list-folders/route.ts`(新增):`POST`。
16. `src/app/api/tasks/list-folders/[id]/route.ts`(新增):`PATCH`、`DELETE`。
17. `src/modules/tasks/components/ThreeColumnLayout.tsx`:`filterTasks(tasks, view, today, new Set())` 補上空的 `Set` 讓型別通過(最小修改)。
18. `docs/tasks/data-model.md` 與 `docs/tasks/api.md`:補齊新表、新欄位與新端點文件。

### 實作步驟
1. **Schema 與 Migration**:修改 `schema.ts`,執行 `npm run tasks:db:generate`,更新 `migrations.test.ts` 的 `SEED` 並跑測試確認 migration 通過。
2. **共用型別與純函式(`lib/`)**:更新 `lib/tasks.ts`、`lib/views.ts`、`lib/listView.ts`、`lib/errors.ts`,以及 `ThreeColumnLayout.tsx` 的最小型別修正,驗證 `views.test.ts` 與 `listView.test.ts`。
3. **伺服器邏輯(`server/`)**:
   - 新增 `server/lists.ts`:
     - `listLists`:依 `position, id` 回傳 `folders` 與未歸檔 `lists`;依 `archivedAt DESC, id DESC` 回傳 `archived`。
     - `createList` / `createFolder`:驗證名稱必填並 trim;計算所屬層級(最上層為資料夾 + 最上層未歸檔清單,資料夾內為該資料夾未歸檔清單)的最大 `position + 1`。
     - `updateList` / `updateFolder`:處理改名、移入/移出資料夾(放新層級最後)、歸檔(保留首次 `archivedAt`)、取消歸檔(放回原 `folderId` 層級最後);驗證 `archived` 須為布林、`folderId` 須存在。
     - `reorderLists`:比照 `reorderChecklistItems` 驗證 `items` 恰好等於該層級所有活躍成員(最上層含資料夾與未歸檔清單,資料夾內僅含未歸檔清單),否則拋 `ValidationError({ items: 'mismatch' })`;重新從 `0` 編號。
     - `deleteFolder`:將資料夾內所有清單(含已歸檔)設 `folderId = null`,未歸檔清單依原順序接在最上層最後,再刪資料夾。
     - `deleteList(id, today)`:在 transaction 內停止該清單的進行中重複規則(補齊後設 `endedAt` 並硬刪明天起未完成實例)、將清單內未進垃圾桶的任務軟刪除(`deletedAt`)、刪除 `task_list_view` 的 `list:${id}` 設定,最後刪除清單列(`ON DELETE SET NULL` 同步清空任務與規則的 `list_id`)。
   - 更新 `server/tasks.ts`、`server/recurrence.ts`、`server/notifications.ts`。
   - 執行 `lists.test.ts` 與 `notifications.test.ts` 驗證。
4. **API Route Handlers**:建立 5 個新 route 檔,只做參數解析(`parseId`、`readJsonObject`)、呼叫 `server/lists.ts` 與 `handleError`。
5. **驗證與文件**:
   - 更新 `docs/tasks/data-model.md` 與 `docs/tasks/api.md`。
   - 執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`。
   - 在沙盒資料庫套用 migration(`PERSONAL_TOOLS_DATA_DIR=~/Developer/TT/gemini/personal-tools-data npm run tasks:db:migrate`)並確認既有任務 `list_id` 為空。
   - 啟動沙盒 dev server 用 `curl` 實測每個新端點(含一個 400 與一個 404)。
   - 填寫回報並 commit。

### 對測試或規格的疑問
- 無阻斷性疑問,四支測試檔與 `docs/tasks/decisions.md` §6i 的規格一致。
- 兩處實作細節先確認如下(若主線無異議就照此實作):
  1. `lib/views.ts` 的 `VIEWS` 陣列會加入 `{ id: 'inbox', label: '收集箱' }`,預計放在 `today` 之前(卡 B 才做左欄 UI,目前 `views.test.ts` 只檢查 `parseView('inbox') === 'inbox'` 與 `trash` 在最後)。
  2. `PUT /api/tasks/lists/order` 若收到非 `null` 且非整數的 `folderId`(例如缺漏或字串),會在 `reorderLists` 回 `ValidationError({ folderId: 'invalid_value' })`;若為整數但資料夾不存在則維持測試要求的 `NotFoundError`。

### 主線確認(2026-11-28)

計畫通過,可以開始實作。兩個細節的答覆:

1. `inbox` 放在 `done` 之後、`habits` 之前(智慧檢視之後、自訂清單之前;左欄的最終排法在卡 B 定)。
2. `folderId` 照計畫:型別不對回 `folderId: 'invalid_value'`,整數但不存在回 `NotFoundError`。

另外注意:
- `updateRule`:現在「沒有實際變化就 return」的判斷只看 `scheduleKeys`、`contentKeys` 與 template。`listId` 要算進「有變化」並寫進規則列,但**不要**放進 `contentKeys`——那條路徑只更新今天之後的實例;`listId` 要移所有未完成、不在垃圾桶的實例(含今天與逾期)。只改 `listId` 時不走 `scheduleChanged` 的重生。
- `deleteList`:停止規則不要在 transaction 裡再呼叫 `stopRule`(它自己開 transaction)。把 `stopRule` 的本體抽成收 `tx` 的內部函式,兩邊共用。
- `deleteList` 只把「還沒在垃圾桶」的任務設 `deletedAt`;已在垃圾桶的保留原本的 `deletedAt`,只靠外鍵清掉 `listId`。
- 通知:規則提醒對「還沒產生實例的展開」也要排除歸檔清單,計畫第 11 點有寫到,回報裡說明怎麼做的。
- `createTask`/`createTasks` 的 `listId` 檢查要查資料庫,不要塞進純的 `collectErrors`;批次新增要在同一個 transaction 裡檢查。

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
  - `src/modules/tasks/db/schema.ts`:新增 `taskListFolder`、`taskList` 表,在 `task` 與 `taskRecurrenceRule` 加入可空外鍵 `listId`(`list_id`)。
  - `src/modules/tasks/drizzle/0013_tricky_madame_hydra.sql` 與 `meta/`:由 `npm run tasks:db:generate` 產生的 migration。
  - `src/modules/tasks/lib/tasks.ts`:`Task` 與 `TaskPatch` 加上 `listId`。
  - `src/modules/tasks/lib/views.ts`:`ViewId` 與 `VIEWS` 加入 `inbox`(放在 `done` 之後、`habits` 之前);`filterTasks` 支援 `ViewId | { listId: number }` 與 `archivedListIds`,智慧檢視排除歸檔清單任務。
  - `src/modules/tasks/lib/listView.ts`:`isListKey` 支援 `inbox` 與 `list:<正整數>`,未存過設定時回傳 `BASE_SETTINGS`。
  - `src/modules/tasks/lib/errors.ts`:加入 `listId`、`folderId`、`items` 的中文欄位錯誤訊息。
  - `src/modules/tasks/server/lists.ts`(新):實作 `listLists`、`createList`、`updateList`、`deleteList`、`createFolder`、`updateFolder`、`deleteFolder`、`reorderLists`。
  - `src/modules/tasks/server/tasks.ts`:`createTask`、`createTasks`(同 transaction 整批檢查)、`updateTask` 支援與驗證 `listId`,重複實例單獨改 `listId` 回 `not_allowed`。
  - `src/modules/tasks/server/recurrence.ts`:抽出 `assertActiveList` 與 `stopRuleInTx`;`createRuleFromTask` 與 `fillRule` 帶入 `listId`;`updateRule` 支援改 `listId` 並移動所有未完成且未進垃圾桶的實例(不走重建)。
  - `src/modules/tasks/server/notifications.ts`:`dueTaskNotifications` 與 `upcomingTaskNotifications` 查詢已歸檔清單 id 集合,排除歸檔清單內的任務、摘要與個別提醒;規則提醒對「還沒產生實例的展開」一併檢查 `rule.listId` 是否在 `archivedListIds` 中,命中則略過。
  - `src/app/api/tasks/lists/route.ts`、`[id]/route.ts`、`order/route.ts`、`list-folders/route.ts`、`[id]/route.ts`(新):實作各端點,只做解析、呼叫 `server/lists.ts` 與 `handleError`。
  - `src/modules/tasks/components/ThreeColumnLayout.tsx`:`filterTasks` 呼叫補上空的 `Set`(最小型別修正)。
  - `docs/tasks/data-model.md`、`docs/tasks/api.md`:補齊新表、新欄位與新端點文件。
- 沒做什麼、為什麼:
  - 沒做左欄清單 UI、新增預設與右欄移動(屬卡 B 範圍)。
  - 未手動修改 `0013_tricky_madame_hydra.sql` 或 `migrations.test.ts` 的 `SEED`(依 `AGENTS.md` 規定,`SEED` 須符合倒數第二版 schema)。
- 每個完成條件怎麼驗證的:
  - `npx next typegen && npx tsc --noEmit && npm run lint && npm test`:全部通過,755/755 測試通過(含 `lists.test.ts`、`notifications.test.ts`、`views.test.ts`、`listView.test.ts`、`migrations.test.ts`)。
  - 沙盒資料庫套用 migration:`PERSONAL_TOOLS_DATA_DIR=~/Developer/TT/gemini/personal-tools-data npm run tasks:db:migrate` 成功套用,查詢 `task` 表 12 筆既有任務 `list_id` 皆為 `null`。
  - 沙盒 dev server 端點實測:啟動於 port 3099 實測所有新端點皆符合預期:`GET /api/tasks/lists` -> 200、`POST /api/tasks/lists` (`name: ""`) -> 400 `VALIDATION_FAILED`、`PATCH /api/tasks/lists/999999` -> 404 `NOT_FOUND`、`POST/PATCH/DELETE /api/tasks/list-folders` -> 201/200/204、`POST/PATCH/DELETE /api/tasks/lists` -> 201/200/204、`PUT /api/tasks/lists/order` -> 204(測試資料已於結束前刪除)。
- 最可能出錯的地方:
  - `drizzle-kit generate` 在 SQLite `ALTER TABLE task ADD list_id REFERENCES task_list(id)` 時未輸出 `ON DELETE SET NULL`,因此 `deleteList` 內在刪除 `task_list` 列前有主動將 `task.listId` 與 `taskRecurrenceRule.listId` 清為 `null`,避免外鍵約束失敗。若未來有其他路徑直接 `DELETE FROM task_list` 會觸發外鍵錯誤,可於後續需要重建表時再補上 SQL 層的 `ON DELETE SET NULL`。
- 疑問:
  - 無。
