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

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
