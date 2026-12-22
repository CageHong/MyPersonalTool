# habits-amount-weekdays-backend

**先擬計畫。** 分支 `gemini/habits-amount-weekdays`(已從 main 開好,主線的決策與測試已 commit)。

## 目標

實作習慣的「完成一定的量」與「指定星期幾」的後端:schema、`lib/habit.ts`、`server/habits.ts`、API、通知。規格是 `docs/tasks/decisions.md` §6j 的「量與指定星期幾」整節(以及它延伸的 §6b)。前端(習慣視圖、右欄、中欄小區塊)是下一張卡,這張不做。

## 背景(相關規則、文件)

- `docs/tasks/decisions.md` §6b、§6j(含「提醒」與「量與指定星期幾」)
- `docs/tasks/data-model.md`、`docs/tasks/api.md`(改了要同步更新)
- 星期 bitmask 的寫法參考 `src/modules/tasks/lib/recurrence.ts` 與 `task_recurrence_rule.weekdays` 的 CHECK
- `src/modules/tasks/lib/date.ts` 的 `weekday()` 是 0 = 週日;bitmask 是 bit 0 = 星期一,注意換算

## 可以改的檔案

- `src/modules/tasks/db/schema.ts`、用 `npm run tasks:db:generate` 產生的新 migration、`src/modules/tasks/db/migrations.test.ts`(種子照倒數第二版)
- `src/modules/tasks/lib/habit.ts`
- `src/modules/tasks/server/habits.ts`、`src/modules/tasks/server/notifications.ts`、`src/modules/tasks/server/reminders.ts`(只在需要依排定日過濾時)
- 既有測試 `src/modules/tasks/server/habits.test.ts`、`notifications.test.ts`、`reminders.test.ts`:只能為了新型別補欄位(例如 `amount: 1`、`weekdays: null`),不改既有斷言;新行為(通知只在排定日)要加測試
- `src/app/api/tasks/habits/**`
- `docs/tasks/data-model.md`、`docs/tasks/api.md`
- 前端因型別改變而編譯不過的地方(`src/modules/tasks/components/`、`lib/habitView.ts`):只做讓 `tsc` 通過的最小改動,不加新 UI

## 不能改的檔案

- 主線測試:`src/modules/tasks/lib/habit.test.ts`、`src/modules/tasks/server/habitsAmountWeekdays.test.ts`
- `docs/tasks/decisions.md`、已存在的 migration 與 `meta/_journal.json`

## 測試(主線提供)

- `src/modules/tasks/lib/habit.test.ts`(新增 `isScheduled`、`periodStart(date, periodType, weekdays)`、amount 加總、weekdays streak 的段落;既有段落只補了型別欄位)
- `src/modules/tasks/server/habitsAmountWeekdays.test.ts`(`unit`、`step`、`setLogCount` 的拆筆方式、`weekdays` 驗證、`scheduledToday`)

函式簽名、欄位名、錯誤 `fields` 代碼都以這兩支測試為準。

## 計畫裡要寫清楚的

1. schema 的改動與 CHECK:`habit.unit`、`habit.step`、`habit.weekdays`、`habit_settings_history.weekdays`、`habit_log.amount`、`period_type` 加 `weekdays`(SQLite 改 CHECK 會重建表,確認 drizzle 產生的 migration 不會弄丟資料,`migrations.test.ts` 要驗到)
2. `streakOf` 的下限:mask 改變要視同改週期,說明你怎麼判斷「同一段設定」
3. `notifications.ts` 裡每一處用到 `periodStart` / `periodEnd` / 進度的地方,各自怎麼處理 `weekdays` 與未排定日
4. `PUT /api/tasks/habits/:id/logs` 的 body 不變(`{ count }`,意思改成總量);確認前端現有的 −/+ 在 step = 1 時行為不變

## 完成條件

- `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 全過
- 兩支主線測試不改動、全過
- `docs/tasks/data-model.md`、`docs/tasks/api.md` 已更新
- 瀏覽器與 `curl` 實測由主線做

## 實作計畫(Gemini 先填,等主線確認)

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
