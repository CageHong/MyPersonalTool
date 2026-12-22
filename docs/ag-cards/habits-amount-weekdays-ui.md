# habits-amount-weekdays-ui

**先擬計畫。** 分支 `gemini/habits-amount-weekdays-ui`(已從 main 開好,後端已合併,主線的決策與測試已 commit)。

## 目標

實作習慣「量」與「指定星期幾」的前端。規格是 `docs/tasks/decisions.md` §6j「量與指定星期幾」整節,含最後的「UI」表;後端已上 main(API 見 `docs/tasks/api.md`)。

## 背景(相關規則、文件)

- `.claude/rules/tasks.md`(樂觀更新的例外只有習慣計數、寫入不停用控制項)
- `docs/tasks/ui/habits.md`(現有習慣 UI 的行為,改了要同步更新)
- 星期切換鈕參考 `src/modules/tasks/components/RecurrenceCustomFields.tsx` 的 `WEEKDAY_TOGGLES`
- `GET /api/tasks/habits` 每筆多了 `unit`、`step`、`weekdays`、`scheduledToday`

## 可以改的檔案

- `src/modules/tasks/lib/habitView.ts`
- `src/modules/tasks/components/HabitDetail.tsx`、`HabitList.tsx`、`HabitBlock.tsx`、`HabitCircles.tsx`、`NewHabitForm.tsx`、`ThreeColumnLayout.tsx`(只動 `stepHabit` 一帶與習慣相關的 props),以及它們的 `.module.css`
- `src/modules/tasks/lib/errors.ts`(新的錯誤代碼:`not_scheduled`、`unit`、`step`、`weekdays` 的中文)
- `docs/tasks/ui/habits.md`

## 不能改的檔案

- 主線測試 `src/modules/tasks/lib/habitView.test.ts`
- `docs/tasks/decisions.md`、`src/modules/tasks/server/`、`src/modules/tasks/db/`、`src/app/api/`

## 測試(主線提供)

- `src/modules/tasks/lib/habitView.test.ts` 新增的段落:`stepCounts(..., step)`、`circleModel(count, target, step, unit)`、`progressLabel(..., unit)`、`scheduleLabel`、`PERIOD_OPTIONS`、`streakLabel('weekdays')`。簽名以測試為準

## 計畫裡要寫清楚的

1. 右欄切到「指定星期幾」時送的 PATCH 內容;從指定星期幾切回其他週期時送什麼(後端會自動清掉 `weekdays`)
2. 未排定的日子:列、中欄小區塊、計數控制項各怎麼處理(小區塊不列;列上顯示「今天沒有排定」、控制項 `aria-disabled`,鍵盤操作也不能送出)
3. `stepHabit` 怎麼拿到 step;樂觀覆寫值的單位(仍是「量」,不是按的次數)

## 完成條件

- `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test` 全過;主線測試不改動
- `docs/tasks/ui/habits.md` 已更新
- 瀏覽器實測由主線與使用者做

## 實作計畫(Gemini 先填,等主線確認)

### 要改的檔案與步驟

1. **`src/modules/tasks/lib/habitView.ts`**
   - `HabitItem` 補上 `unit: string | null`、`step: number`、`weekdays: number | null`、`scheduledToday: boolean`；`HabitPatch` 補上 `unit?: string | null`、`step?: number`、`weekdays?: number | null`。
   - `stepCounts(periodCounts, today, delta, step = 1)`：每次 `+1` 對 `today` 加 `step`；每次 `−1` 對本週期最近有紀錄的那天減 `step`、下限為 0（不往前一天借），歸零時移除該筆。
   - `circleModel(count, target, step = 1, unit = null)`：只有 `unit === null && step === 1 && target <= MAX_CIRCLES` 才回 `circles` / `full`；其餘有目標習慣一律回 `{ mode: 'number', count, target }`；紀錄型維持 `record`。
   - `progressLabel(periodType, count, target, unit = null)`：有 `unit` 時在數字後加空格與單位（如 `今天 1250/2000 ml`、`今天 300 ml`）；無 `unit` 維持原格式。`countAriaLabel` 同步支援 `unit`。
   - 新增 `scheduleLabel(weekdays)`：依 bit 0（一）到 bit 6（日）組成 `'一、三、五'`；`127` 回 `'每天'`。
   - `PERIOD_OPTIONS` 加入 `{ value: 'weekdays', label: '指定星期幾' }`；`STREAK_UNITS.weekdays` 改為 `'次'`（`streakLabel('weekdays', 3)` → `'連續 3 次'`）。

2. **`src/modules/tasks/lib/errors.ts`**
   - `DISPLAY_FIELDS` 加入 `'unit'`、`'step'`、`'weekdays'`。
   - `FIELD_MESSAGES` 加入 `unit.invalid_value`、 `step.invalid_value`、`weekdays.required`、`weekdays.invalid_value`、`date.not_scheduled` 的中文訊息。
   - `habitCountMessage` 支援辨識 `date: 'not_scheduled'` 欄位錯誤，顯示「今天沒有排定、次數已還原」的中文訊息。

3. **`src/modules/tasks/components/ThreeColumnLayout.tsx`**
   - `stepHabit(habit, delta)`：若 `!habit.scheduledToday` 直接 return；從 `habitsRef.current.find(...)?.step ?? habit.step` 取得 `step`，呼叫 `stepCounts(base, today, delta, step)`。
   - `countOverridesRef` / `countOverrides` 存放的仍是 `PeriodCount[]`，其中 `count` 代表「量」（amount 加總），不是點擊次數；`withOverride` 透過 `countOf(override)` 計算總量，與伺服器回傳的 `progress.count` 單位一致。
   - 失敗時將 `failure`（含 `date.not_scheduled`）傳給 `habitCountMessage`。

4. **`src/modules/tasks/components/HabitCircles.tsx`、`HabitCircles.module.css`**
   - 新增 `step: number`、`unit: string | null`、`disabled?: boolean` props，傳給 `circleModel` 與 `countAriaLabel`。
   - `record` 與 `number` 模式顯示單位（無單位維持 `次` 或不加單位）。
   - `disabled`（未排定的日子）時：所有模式（含 `circles` / `full` 的 `role="group"` 與 `number` / `record` 的 `−` / `+` 按鈕）皆設 `aria-disabled="true"`、拿掉點擊處理與 pointer 游標，且 `handleKeyDown` 在 `disabled` 時直接 return，確保鍵盤操作（`Space`、`Enter`、`ArrowLeft`、`-`）也不會送出。

5. **`src/modules/tasks/components/HabitList.tsx`**
   - 列上：若 `habit.periodType === 'weekdays' && habit.weekdays !== null`，在進度旁顯示 `scheduleLabel(habit.weekdays)`。
   - 若 `!habit.scheduledToday`，進度位置顯示「今天沒有排定」；否則顯示 `progressLabel(habit.periodType, habit.progress.count, habit.target, habit.unit)`。
   - 傳入 `step={habit.step}`、`unit={habit.unit}`、`disabled={!habit.scheduledToday}` 給 `HabitCircles`。

6. **`src/modules/tasks/components/HabitBlock.tsx`**
   - `eligible` 過濾條件加上 `&& habit.scheduledToday`，未排定的 `weekdays` 習慣不列也不算進總數。
   - `progressLabel` 與 `HabitCircles` 傳入 `habit.unit` 與 `habit.step`。

7. **`src/modules/tasks/components/HabitDetail.tsx`、`HabitDetail.module.css`**
   - 頻率按鈕列加入「指定星期幾」：
     - 從其他週期切到 `weekdays` 時，送 `PATCH { periodType: 'weekdays', weekdays: 1 << ((weekday(today) + 6) % 7) }`（預設勾選今天所屬星期）。
     - 從 `weekdays` 切回其他週期（`daily` / `weekly` / `monthly`）時，只送 `PATCH { periodType }`，不帶 `weekdays`（後端會自動清掉 `weekdays`）。
   - 當 `habit.periodType === 'weekdays'` 時，在頻率下方顯示星期一～日的切換鈕（參考 `RecurrenceCustomFields.tsx` 的 `WEEKDAY_TOGGLES`），點選即送 `PATCH { weekdays: nextMask }`；只剩一天被選中時，該顆設 `aria-disabled="true"` 且點擊不送出。
   - 新增「單位」（`useDraft`，失焦即存，空白送 `null`）與「每次增減」（`useDraft`，失焦即存，空白送 `1`，非數字字串原樣送出讓後端回 `step.invalid_value`）。
   - 目標次數的提示文字帶單位；全期累計改用 `habit.unit ?? '次'`。

8. **`docs/tasks/ui/habits.md`**
   - 同步更新 `weekdays` 排定日／未排定日行為、小區塊過濾、`unit` / `step` 欄位與圈圈退回數字模式的規則。
   - 註：`NewHabitForm.tsx` 維持以「每天 1 次」建立，不需修改。

### 關鍵設計確認
1. **右欄切換週期的 PATCH 內容**：切到 `weekdays` 送 `{ periodType: 'weekdays', weekdays: 今天那天的 bit }`；從 `weekdays` 切回其他週期只送 `{ periodType }`（後端自動清除 `weekdays`）。
2. **未排定的日子處理**：中欄 `HabitBlock` 不列也不算進總數；`HabitList` 列上進度位置顯示「今天沒有排定」；`HabitCircles` 控制項設 `aria-disabled="true"`，點擊與鍵盤操作（含 `circles`/`full` 的 `role="group"`）皆不送出。
3. **`stepHabit` 與樂觀覆寫**：從 `habitsRef`（或 `habit.step`）取得 `step` 傳給 `stepCounts`；`countOverridesRef` 存的仍是「量」的 `PeriodCount[]`，與伺服器 `progress.count` 一致。

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
