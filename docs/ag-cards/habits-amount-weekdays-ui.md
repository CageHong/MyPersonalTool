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

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
