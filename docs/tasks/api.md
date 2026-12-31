# API

端點清單與回傳順序。**新增或修改 route 前讀這一份。**

錯誤形狀、錯誤碼、驗證該寫在哪一層是全域契約,放在根目錄的 `CLAUDE.md`(平台規則),不在這裡重複。

事實來源是 `src/app/api/` 底下的檔案;本檔與程式碼不一致時以程式碼為準,並在同一次修改裡更新本檔。

## 端點

| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/tasks/tasks` | 列出全部未進垃圾桶的任務;查詢前先補齊重複實例,所以不是 safe,但冪等(水位線 + 唯一鍵) |
| POST | `/api/tasks/tasks` | 建立;可帶 `parentTaskId` 建立子任務(清單跟著母任務,另外指定不同的 `listId` 回 `not_allowed`;母任務不存在 `invalid_value`、超過一層 `too_deep`、是重複實例 `recurring`);不可設定 `recurrenceRuleId`、`occurrenceDate`(收到回 `VALIDATION_FAILED`,值為 `not_allowed`) |
| POST | `/api/tasks/tasks/batch` | 批次建立 `{ tasks: [...] }`(每筆同 POST `/api/tasks/tasks` 的 body),1 到 100 筆,整批成功才寫入;成功 201,回傳陣列。錯誤的 `fields` key 是「索引.欄位」 |
| PATCH | `/api/tasks/tasks/:id` | 部分更新 `{ title?, notes?, dueDate?, dueTime?, scheduledAt?, durationMinutes?, priority?, parentTaskId?, pinned?, excludeFromSummary?, listId?, done? }`;不收 `completedAt`;不可設定 `recurrenceRuleId`、`occurrenceDate`(`not_allowed`),重複實例與子任務不可單獨改 `listId`(`not_allowed`);`parentTaskId` 的錯誤同 POST,`null` = 變成獨立任務;`done` 與 `listId` 連動子任務(decisions §6g);垃圾桶內任務回 404;回傳的 task 含唯讀欄位 `editedAt`、`deletedAt` |
| DELETE | `/api/tasks/tasks/:id` | 軟刪除(連同子任務移至垃圾桶,checklist 與提醒保留);已在垃圾桶回 404;成功 204 |
| GET | `/api/tasks/trash` | 列出垃圾桶裡的任務,依 `deletedAt` 降冪、再以 `id` 降冪排序 |
| DELETE | `/api/tasks/trash` | 清空垃圾桶(永久硬刪所有垃圾桶任務,連同 checklist 與提醒);成功 200,回 `{ deleted: number }` |
| POST | `/api/tasks/trash/:id/restore` | 還原垃圾桶裡的任務(非垃圾桶任務回 404);沒有 body;跟著它進垃圾桶的子任務一起還原;成功 200,回還原後的任務 |
| DELETE | `/api/tasks/trash/:id` | 永久硬刪單筆垃圾桶任務(非垃圾桶任務回 404),連同垃圾桶裡的子任務、checklist 與提醒;成功 204 |
| GET | `/api/tasks/tasks/:id/checklist-items` | 列出該任務的 checklist 項目(依 position) |
| POST | `/api/tasks/tasks/:id/checklist-items` | 新增項目,放在最後 |
| POST | `/api/tasks/tasks/:id/checklist-items/batch` | 批次新增 `{ titles: [...] }`,1 到 100 筆,整批放在最後,整批成功才寫入;成功 201 |
| PUT | `/api/tasks/tasks/:id/checklist-items/order` | 重新排序,body `{ itemIds }` 必須恰好是該任務的全部項目 |
| PATCH | `/api/tasks/checklist-items/:itemId` | 部分更新 `{ title?, done? }` |
| DELETE | `/api/tasks/checklist-items/:itemId` | 刪除 |
| POST | `/api/tasks/tasks/:id/recurrence` | 把任務變成重複規則的第一個實例,body `{ freq, interval, weekdays?, startDate, until? }`(`until` 早於第一個日期回 `before_start`);子任務(`parentTaskId: set`)與有子任務(`subtasks: exists`)或排程(`schedules: exists`)的任務不能重複;成功 201,回傳規則 |
| GET | `/api/tasks/recurrence-rules` | 列出進行中的重複規則(`endedAt` 為 null,依 id 升冪) |
| GET | `/api/tasks/recurrence-rules/:ruleId` | 規則欄位加 `checklist: string[]`(範本標題);已停止的規則照樣回傳 |
| PATCH | `/api/tasks/recurrence-rules/:ruleId` | 部分更新規則參數與範本 `{ freq?, interval?, weekdays?, startDate?, until?, title?, notes?, priority?, excludeFromSummary?, listId?, checklist? }`(`until: null` = 改回永不結束);已停止的規則回 400 |
| POST | `/api/tasks/recurrence-rules/:ruleId/stop` | 停止重複,冪等,沒有 body |
| GET | `/api/tasks/lists` | 列出資料夾與自訂清單 `{ folders, lists, archived }`(`folders`、`lists` 依 `position`;`lists` 只含未歸檔;`archived` 依 `archivedAt` 新到舊) |
| POST | `/api/tasks/lists` | 建立清單 `{ name, folderId? }`;成功 201 |
| PATCH | `/api/tasks/lists/:id` | 更新清單 `{ name?, folderId?, archived? }` |
| DELETE | `/api/tasks/lists/:id` | 刪除清單(停止規則、任務進垃圾桶、清除呈現設定、刪除清單);成功 204 |
| PUT | `/api/tasks/lists/order` | 重新排序某層級的清單與資料夾 `{ folderId, items: [{ type, id }] }`;成功 204 |
| POST | `/api/tasks/list-folders` | 建立清單資料夾 `{ name }`;成功 201 |
| PATCH | `/api/tasks/list-folders/:id` | 重新命名資料夾 `{ name }` |
| DELETE | `/api/tasks/list-folders/:id` | 刪除資料夾(內含清單移到最上層最後);成功 204 |
| GET | `/api/tasks/tags` | 列出全部標籤(依 id 升冪),每筆 `{ id, name, createdAt, updatedAt }` |
| POST | `/api/tasks/tags` | 建立標籤 `{ name }`;同名(不分大小寫)回 `name: taken`;成功 201 |
| PATCH | `/api/tasks/tags/:id` | 重新命名 `{ name }`;同名回 `name: taken` |
| DELETE | `/api/tasks/tags/:id` | 刪除標籤,從任務與規則上拿掉,並清除它的呈現設定;成功 204 |
| GET | `/api/tasks/schedules?from=&to=` 或 `?taskId=` | 一段日期(兩端都含,也含前一天跨午夜延續進來的)或一個任務的排程,依日期、時刻排序;每筆 `{ id, taskId, date, startTime, durationMinutes, note, createdAt, updatedAt }`;垃圾桶裡的任務不算 |
| GET | `/api/tasks/schedules/unscheduled` | 可以排但一段都沒排的任務 id `number[]`:未完成、不是重複實例、不在歸檔清單 |
| POST | `/api/tasks/schedules` | 建立 `{ taskId, date, startTime, durationMinutes, note? }`;重複實例回 `taskId: recurring`;成功 201 |
| PATCH | `/api/tasks/schedules/:id` | 部分更新 `{ date?, startTime?, durationMinutes?, note? }`;不能換任務(`taskId: not_allowed`) |
| DELETE | `/api/tasks/schedules/:id` | 刪除;成功 204 |
| GET | `/api/tasks/goals` | 列出全部目標(有目標日的在前、近的先,其餘依 id 升冪) |
| POST | `/api/tasks/goals` | 建立 `{ title, description?, goalType?, status?, targetDate? }`;`goalType` 預設 `project`、`status` 預設 `active`;成功 201 |
| PATCH | `/api/tasks/goals/:id` | 部分更新,欄位同 POST;`description`、`targetDate` 可以是 `null` |
| DELETE | `/api/tasks/goals/:id` | 硬刪除;成功 204 |
| GET | `/api/tasks/list-views` | 列出存過的清單呈現設定 `[{ listKey, groupBy, sortBy, sortDirection, updatedAt }]`;沒存過的清單不在裡面,由前端套預設值 |
| PUT | `/api/tasks/list-views/:listKey` | 整份替換某個清單的設定 `{ groupBy, sortBy, sortDirection }`(upsert,冪等);`listKey` 可以是 `today` / `next7` / `open` / `done` / `inbox` / `list:<正整數>` / `tag:<正整數>` |
| GET | `/api/tasks/habits` | 列出全部(依 `sortOrder`),每筆加 `paused`、`scheduledToday`、`periodStart`、`progress { count, target, achieved }`、`streak`、`periodCounts`(本週期內有紀錄的日期與量加總,新的在前)、`totalLogs`(全期量加總)、`week`(本週一到日,同 history 的 `days`) |
| POST | `/api/tasks/habits` | 建立 `{ name, periodType, target?, unit?, step?, weekdays?, excludeFromSummary? }`;成功 201 |
| PATCH | `/api/tasks/habits/:habitId` | 部分更新 `{ name?, periodType?, target?, unit?, step?, weekdays?, excludeFromSummary? }` |
| DELETE | `/api/tasks/habits/:habitId` | 硬刪除,連同 log、設定歷史、停止區間 |
| GET | `/api/tasks/habits/:habitId/history?from=&to=` | 單一習慣的歷史 `{ startedOn, days, periods, achieved, counted, longestStreak }`(兩端都含,最多 371 天;`to` 可以晚於今天)。`days` 每筆 `{ date, count, target, status, level }`、`periods` 每筆 `{ periodType, start, end, count, target, status }`,值的意思見 `src/modules/tasks/lib/habitHistory.ts`;規則見 decisions §6m |
| POST | `/api/tasks/habits/:habitId/logs` | 記一次 `{ date }`(`amount = 1`);成功 201 |
| PUT | `/api/tasks/habits/:habitId/logs?date=YYYY-MM-DD` | 把該日期總量設成 `{ count }`(絕對值),回 `{ date, count }`;依 `step` 拆補或從最新筆刪除重補,`count: 0` 是清空。UI 的計數一律走這裡 |
| DELETE | `/api/tasks/habits/:habitId/logs?date=YYYY-MM-DD` | 刪該日期最新的一筆;日期放 query string,不放 body |
| POST | `/api/tasks/habits/:habitId/pause` | 停止,沒有 body;已停止時 400,不冪等 |
| POST | `/api/tasks/habits/:habitId/resume` | 恢復,沒有 body;未停止時 400 |
| GET | `/api/tasks/notification-settings` | 取得三則摘要的通知設定 `{ morning, afternoon, evening }`(各自為 `{ time, enabled }`;未存過回預設值) |
| PUT | `/api/tasks/notification-settings` | 整份替換三則摘要設定(驗證 `HH:MM`、boolean 與 `morning < afternoon < evening`) |
| GET | `/api/tasks/reminders?taskId=\|ruleId=\|habitId=` | 列出該項目的個別提醒(依 id 升冪);query 必須恰好給三個 id 之一 |
| POST | `/api/tasks/reminders` | 新增個別提醒,body 為 `{ taskId \| ruleId \| habitId, ...input }`(單一項目上限 5 則);成功 201 |
| PUT | `/api/tasks/reminders/:reminderId` | 整份替換提醒設定(沿用原 owner) |
| DELETE | `/api/tasks/reminders/:reminderId` | 刪除個別提醒;成功 204 |
| GET | `/api/tasks/upcoming-notifications` | 接下來 24 小時會送的通知,依日期、時刻排序;每筆 `{ kind: 'summary', date, time, summary, title }`、`{ kind: 'habit', date, time, reminderId, habitId, title }` 或 `{ kind: 'task', date, time, reminderId, taskId, ruleId, title }`(實例還沒產生時 `taskId` 是 null)。規則見 decisions §6j |
| GET | `/api/tasks/project-todos` | 列出所有專案待辦來源 `{ configured, projects }`（每筆 `{ id, name, path, origin, missing, openCount, issueCount }`；`openCount` 不含子任務，`issueCount` 含錯誤與警告，`missing` 時皆為 0）；設定檔不存在時 `configured: false` |
| GET | `/api/tasks/project-todos/dated` | 列出所有專案中未完成且有截止日的任務與子任務 `{ configured, items }`（每筆帶 `revision`、`line`、`raw`，供 PATCH 使用）（依 `dueDate` 升冪、專案順序與行號排序）；前端再用 `filterProjectTodosByScope` 依今天/未來 7 天篩選 |
| GET | `/api/tasks/project-todos/:id` | 取得單一專案待辦詳情 `{ project, revision, groups, issues }`；`revision` 是檔案內容的雜湊，任務與子任務帶 `line`（行號）與 `raw`（那一行原文）；`missing: true` 時回空 `groups` 與 `issues` |
| PATCH | `/api/tasks/project-todos/:id` | 修改檔案裡的一個任務或子任務並寫回 `.md`，body `{ line, raw, revision, done?, title?, dueDate?, priority? }`（前三個照讀到的帶回；`dueDate`、`priority` 可為 `null`；`priority` 為 1、3、5）；`done` 連動母子任務（decisions §6l）；成功 200，回 `{ line, previousRevision, revision, lines }`（`line` 是實際改到的行號，`lines` 是有改到的行）。檔案對不上回 400（`line: 'changed'`），標題含欄位標記或換行 `title: 'reserved_marker'`，不是 UTF-8 `file: 'invalid_encoding'` |
| DELETE | `/api/tasks/project-todos/:id` | 從設定檔 `files` 移除手動列出的專案來源，成功 204；自動探測來源不可移除，回 400（`id: 'cannot_remove_auto'`） |

任務都帶 `tagIds: number[]`(含垃圾桶)。寫入用 `tags: string[]`(名稱,整份取代,沒有的會建立;名稱不合法回 `tags: invalid_value`),POST、batch、PATCH 任務與 PATCH 規則都收。規則進行中的實例不可單獨改(`tags: not_allowed`)。

用 PATCH 不用 PUT:勾完成只改 `completedAt` 一個欄位,不是整個資源替換。

新增 route 時,`errorResponse`、`handleError`、`parseId`、`readJsonObject` 從 `src/app/api/_lib/http.ts` import,不要在 route 檔內重寫。

## `GET /api/tasks/tasks` 的回傳順序

- 排序在 `listTasks()` 裡用 SQL `ORDER BY` 完成,route handler 與前端不排序。
- 順序:未完成在前(`completedAt IS NULL`),已完成在後;同一組內 `createdAt` 升冪,再以 `id` 升冪打破平手。
- 這是 API 的預設順序。畫面上各清單的分組、排序、置頂由前端的 `arrangeTasks`(`src/modules/tasks/lib/listView.ts`)在篩選之後計算,不走 `?sort=`(理由見 `docs/tasks/decisions.md` §6d)。
- `listTasks()` 仍接受排序選項參數,`ORDER BY` 從白名單組出;現在只有一種選項(上述預設)。
