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

### 要改的檔案

1. `src/modules/tasks/db/schema.ts`、`src/modules/tasks/drizzle/`(以 `npm run tasks:db:generate` 產生)、`src/modules/tasks/db/migrations.test.ts`
2. `src/modules/tasks/lib/habit.ts`
3. `src/modules/tasks/server/habits.ts`
4. `src/modules/tasks/server/notifications.ts`
5. `src/modules/tasks/lib/habitView.ts`(僅補 `Record<PeriodType, string>` 的 `'weekdays'` 鍵值以通過 `tsc`,不加新 UI)
6. `src/modules/tasks/server/habits.test.ts`、`src/modules/tasks/server/notifications.test.ts`(僅補新型別欄位與新增「`weekdays` 通知只在排定日」測試)
7. `docs/tasks/data-model.md`、`docs/tasks/api.md`

(`src/modules/tasks/server/reminders.ts` 僅處理提醒 CRUD,依排定日過濾都在 `notifications.ts`,無需修改;`src/app/api/tasks/habits/**` 直接轉傳 `CreateHabitInput` / `UpdateHabitPatch` 與 `{ count }` 給 `server/habits.ts`,簽名不變。)

### 實作步驟與關鍵設計

#### 1. Schema、Migration 與 `migrations.test.ts`
- `habit`:
  - `periodType` enum 與 `habit_period_type_check` 加入 `'weekdays'`。
  - 新增 `unit: text('unit')`(可空)。
  - 新增 `step: integer('step').notNull().default(1)` + CHECK `habit_step_check`:`step >= 1`。
  - 新增 `weekdays: integer('weekdays')`(可空)+ CHECK `habit_weekdays_check`:`(period_type = 'weekdays' AND weekdays BETWEEN 1 AND 127) OR (period_type <> 'weekdays' AND weekdays IS NULL)`。
- `habit_log`:
  - 新增 `amount: integer('amount').notNull().default(1)` + CHECK `habit_log_amount_check`:`amount >= 1`。
- `habit_settings_history`:
  - `periodType` enum 與 `habit_settings_history_period_type_check` 加入 `'weekdays'`。
  - 新增 `weekdays: integer('weekdays')`(可空)+ CHECK `habit_settings_history_weekdays_check`:同 `habit_weekdays_check`。
- 執行 `npm run tasks:db:generate` 產生 migration。SQLite 修改 CHECK 約束會重建表,確認產生的 SQL 完整複製既有資料並保留外鍵關聯。
- `migrations.test.ts`:維持 `SEED` 為倒數第二版 schema(不帶新欄位),驗證舊資料在重建表與新增預設欄位後筆數不變、無外鍵違規。

#### 2. `src/modules/tasks/lib/habit.ts`
- `PERIOD_TYPES` 加入 `'weekdays'`;`HabitSettings` 加 `weekdays: number | null`;`HabitLogEntry` 改為 `{ date: string; amount: number }`;`settingsAt` 回傳含 `weekdays`。
- 新增 `isScheduled(date: string, weekdays: number): boolean`:將 `weekday(date)`(0 = 週日)換算為 `bit = (weekday(date) + 6) % 7`(bit 0 = 星期一),回傳 `(weekdays & (1 << bit)) !== 0`。
- `periodStart(date, periodType, weekdays?)`:`periodType === 'weekdays'` 時,若當天排定則回 `date`,否則往前最多找 6 天回傳最近的排定日;`periodEnd(start, periodType)` 對 `'weekdays'` 回傳 `start`。
- `progressOf`:將符合週期的 log 改為加總 `log.amount`;當 `periodType === 'weekdays'` 時,只有排定日(`isScheduled(log.date, habit.weekdays!)`)且 `log.date === periodStartDate` 的 log 才計入(未排定日的 log 不歸入前一個排定日)。
- `streakOf`:
  - **「同一段設定」與下限判斷**:從 `sorted`(已過濾 `effectiveFrom <= today`)最新一筆往回走,「同一段設定」的條件為 `entry.periodType === current.periodType` 且(當 `periodType === 'weekdays'` 時)`entry.weekdays === current.weekdays`。任何 `periodType` 改變或 `weekdays` bitmask 改變都視為切斷設定段,從該段第一筆 `sorted[lowerIndex]` 起算。下限 `lowerBound` 在 `'weekdays'` 時取 `sorted[lowerIndex].effectiveFrom`(因未排定日 `effectiveFrom` 不應把前一個排定日拉進來),其餘週期維持 `periodStart(sorted[lowerIndex].effectiveFrom, periodType)`。
  - **未排定日 log**:建立 `counts` map 時,對 `'weekdays'` 只計入 `isScheduled(log.date, current.weekdays!)` 的 log,並以 `log.amount` 加總。
  - **當前週期未達成判定**:將原本 `!isCurrent` 改為 `end < today`(週期最後一天已過才算斷)。一般週期行為不變;`weekdays` 在未排定日看最後一個排定日時 `end < today`,沒達成即斷。

#### 3. `src/modules/tasks/server/habits.ts` 與 API
- `CreateHabitInput` / `UpdateHabitPatch` 加入 `unit?: string | null`、`step?: number`、`weekdays?: number | null`;`HabitSummary` 加入 `scheduledToday: boolean`。
- 驗證:
  - `unit`:非 null 時必須為字串,`trim()` 後空字串存 `null`,超過 10 字回 `{ unit: 'invalid_value' }`。
  - `step`:須為正整數(`>= 1`),否則 `{ step: 'invalid_value' }`。
  - `weekdays`:依更新後的最終 `periodType` 檢查—`'weekdays'` 時必填(`== null` 回 `required`,非 1–127 整數回 `invalid_value`);非 `'weekdays'` 時若傳入非 null 值回 `{ weekdays: 'invalid_value' }`,而從 `'weekdays'` 切換成其他週期且未傳 `weekdays` 時自動清為 `null`。
- `updateHabit`:`unit`、`step` 變動不寫 `habit_settings_history`;`periodType`、`target`、`weekdays` 任一實際變動時寫入完整一筆歷史(含 `weekdays`)。
- `addLog` / `setLogCount`:依 `settingsAt(history, date)` 判斷該日當時生效的設定,若為 `'weekdays'` 且 `!isScheduled(date, settings.weekdays!)` 回 `ValidationError({ date: 'not_scheduled' })`。
- `setLogCount`:`PUT /api/tasks/habits/:id/logs` 的 body 維持 `{ count }`(語意為該日總量):
  - 取得該日現有 logs(依 `id` 降冪)計算現有加總 `currentTotal`。
  - 若 `count < currentTotal`:從最新一筆開始刪除,直到剩餘加總 `<= count`。
  - 計算差額 `diff = count - remainingTotal`:若 `diff > 0`,拆成 `Math.floor(diff / habit.step)` 筆 `amount = habit.step`,若有餘數 `diff % habit.step > 0` 再補一筆該餘數。
  - 現有前端 −/+ 在 `step = 1` 時,每次送出 `count ± 1`,增補 1 筆 `amount = 1` 或刪除最新 1 筆 `amount = 1`,行為與原本完全一致。
- `listHabits(today)`:
  - `start = periodStart(today, row.periodType, row.weekdays)`。
  - `scheduledToday = row.periodType !== 'weekdays' || isScheduled(today, row.weekdays!)`。
  - `periodCounts` 與 `totalLogs` 改為 `log.amount` 加總。

#### 4. `src/modules/tasks/server/notifications.ts`
- `buildSummaryBody`:
  - `activeTargeted` 改為 `habits.filter((h) => !h.paused && h.target !== null && h.scheduledToday)`。
  - `morning` / `afternoon`:`weekdays` 習慣只在排定日進入摘要。
  - `evening`:既有的 `!h.progress.achieved && periodEnd(h.periodStart, h.periodType) === today` 搭配 `h.scheduledToday`,只在「今天是排定日且未達成」時進入晚上收尾(在未排定日不會送出)。
- `dueTaskNotifications`(個別習慣提醒):
  - `if (!h || h.paused || !h.scheduledToday) continue`,未排定日不送出。
- `upcomingTaskNotifications`(接下來 24 小時):
  - 算出 `remindDateForTime` 後,若 `h.periodType === 'weekdays' && !isScheduled(remindDateForTime, h.weekdays!)` 則 `continue` 過濾掉。
  - 比較是否同週期已達標時,呼叫 `periodStart(remindDateForTime, h.periodType, h.weekdays) === h.periodStart`。

#### 5. 最小編譯修正、文件與驗證
- `src/modules/tasks/lib/habitView.ts`:`PERIOD_LABELS` 與 `STREAK_UNITS` 補上 `weekdays`。
- `habits.test.ts`、`notifications.test.ts`:補齊型別欄位,並在 `notifications.test.ts` 加入 `weekdays` 習慣在排定日/未排定日的摘要與提醒測試。
- 同步更新 `docs/tasks/data-model.md` 與 `docs/tasks/api.md`。
- 依序跑 `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 驗證全過。

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
  - `src/modules/tasks/db/schema.ts`:新增 `habit.unit` / `step` / `weekdays`、`habit_log.amount`、`habit_settings_history.weekdays` 與 `'weekdays'` 週期及 CHECK 約束。
  - `src/modules/tasks/drizzle/0014_fair_wallow.sql`、`0015_broad_scalphunter.sql`:以 `npm run tasks:db:generate` 分兩步產生加欄位與重建表 CHECK 約束的 migration。
  - `src/modules/tasks/db/migrations.test.ts`:補上 `task_list_folder`、`task_list` 種子(含 `habit` 四張 cascade 子表各一筆),驗證重建 `habit` 後資料保留且外鍵無違規。
  - `src/modules/tasks/lib/habit.ts`:實作 `isScheduled`、`weekdays` 版的 `periodStart` / `periodEnd` / `previousPeriodStart`、`amount` 加總的 `progressOf` 與 `streakOf`(含 mask 變更重算下限、`end < today` 判定、排除未排定日 log)。
  - `src/modules/tasks/server/habits.ts`:加入 `unit` / `step` / `weekdays` 驗證與歷史記錄、`addLog` / `setLogCount` 排定日檢查(早於建立日退回用目前 `habit` 設定)、依 `step` 拆補/刪除的 `setLogCount`、`listHabits` 的 `scheduledToday` 與 `amount` 加總。
  - `src/modules/tasks/server/notifications.ts`:三則摘要與個別習慣提醒過濾未排定日、`upcomingTaskNotifications` 依目標提醒日判斷排定與否並傳入 `weekdays`。
  - `src/modules/tasks/lib/habitView.ts`:`PERIOD_LABELS` 與 `STREAK_UNITS` 補上 `weekdays` 以通過 `tsc`。
  - `src/modules/tasks/server/notifications.test.ts`:新增 `weekdays` 習慣在摘要、個別提醒、24 小時預告的測試。
  - `docs/tasks/data-model.md`、`docs/tasks/api.md`:同步更新習慣欄位、領域規則與 API 說明。
- 沒做什麼、為什麼:
  - `src/modules/tasks/server/reminders.ts`:僅做提醒 CRUD,不涉排定日過濾,不需修改。
  - 前端 UI(習慣視圖、右欄、中欄小區塊):依任務卡範圍屬下一張卡,本卡未做。
- 每個完成條件怎麼驗證的:
  - `npx next typegen`、`npx tsc --noEmit`、`npm run lint`:全部執行通過,0 錯誤。
  - `npm test`:879/879 測試全部通過(含主線兩支測試 `habit.test.ts` 35/35、`habitsAmountWeekdays.test.ts` 與 `migrations.test.ts` 2/2、`notifications.test.ts` 新增測試),兩支主線測試未改動。
  - `docs/tasks/data-model.md`、`docs/tasks/api.md`:已更新並對齊實作。
- 最可能出錯的地方:
  - Drizzle Kit 0.31.x 若在同一次 `generate` 同時加欄位與改 CHECK 會產生 `SELECT <新欄位> FROM 舊表` 的錯誤 SQL,因此拆成 0014(加欄位)與 0015(重建表改 CHECK)兩支 migration;已透過 `migrations.test.ts` 確認從 0013 前進到 0015(以及從 0014 前進到 0015)皆正常。
- 疑問:
  - 無。
