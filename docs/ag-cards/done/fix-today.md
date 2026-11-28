# 開發任務:tasks 的「今天」統一來源並在跨日時更新(fix-today)

## 0. 準備(第一步)

```bash
git fetch   # worktree 跟主 repo 共用 git 資料,通常不需要
git switch -c gemini/fix-today main
```

- 只在這個 worktree(`~/Developer/TT/gemini/personal-tools`)工作。資料夾預設指向旁邊的 `~/Developer/TT/gemini/personal-tools-data/`(假資料)。不要設定 `PERSONAL_TOOLS_DATA_DIR`、`FINANCE_DB_PATH`、`PACR_DATA_DIR`,不要開啟這個 worktree 以外的任何路徑。
- 規則照 `AGENTS.md`;本卡跟它衝突時以本卡為準。

## 目標

`docs/tasks/backlog.md`「已知問題」的這一列:

> `CategoryColumn` 的「今天」在伺服器端與瀏覽器端可能不一致(`/tasks` 是靜態頁面,日期在建置時固定),會造成 hydration 錯誤與整棵子樹重新產生

做三件事,依序:

1. **先確認問題還在不在**。`src/app/tasks/page.tsx` 用 `Suspense` 包住讀 `useSearchParams` 的 `ThreeColumnLayout`;Next.js 對這種頁面會在邊界內改走 client render,伺服器產生的 HTML 只有 fallback(`PageSkeleton`)。如果是這樣,`today` 根本不會在伺服器端算,就不會有 hydration 不一致。用 `npm run build` + `npm run start` 開 `/tasks`,看瀏覽器 console 有沒有 hydration 的警告,並檢查 `PageSkeleton` 本身有沒有用到日期。結論寫進回報(有 / 沒有、怎麼確認的)。
2. **「今天」只有一個來源,而且跨日會更新**。現在各元件在 render 時各自呼叫 `todayIso()`:`ThreeColumnLayout.tsx`(render 時一次、步進計數時一次)、`MonthCalendar.tsx`、`DueDateDialog.tsx`(兩處)。分頁開著過了午夜,畫面要等下一次重新 render 才會換日,而且各元件換日的時間點不同。改成:
   - `src/modules/tasks/lib/date.ts` 加一個純函式 `msUntilNextLocalMidnight(now: Date): number`(到下一個本地午夜的毫秒數;照檔頭的規則只用本地 getter,不用 `toISOString`),並在 `date.test.ts` 加測試(一般時刻、23:59:59、夏令時間切換當天各一個)。
   - 新增 `src/modules/tasks/lib/useToday.ts`:回傳今天的 `YYYY-MM-DD`;用 `setTimeout(msUntilNextLocalMidnight(new Date()))` 在午夜更新並排下一次;分頁從背景回來(`visibilitychange` 變成 visible)時重算一次(電腦睡眠時計時器不可靠);卸載時清掉計時器與監聽。
   - `ThreeColumnLayout` 用 `useToday()` 取得 `today`,往下傳給需要的元件(`CategoryColumn` 已經是用 props 收);`MonthCalendar`、`DueDateDialog` 改成從 props 收 `today`,不自己呼叫 `todayIso()`。事件處理裡用到的今天(例:步進計數)用同一個 `today`。
   - `todayIso()` 本身保留(server 端的程式也在用)。
3. **更新文件**:`docs/tasks/backlog.md` 那一列依第 1 步的結論改寫或移除;如果 `docs/tasks/` 有描述元件資料流的地方提到 `todayIso`,一併更新。

## 背景(相關規則、文件)

- `CLAUDE.md`(平台規則:高風險步驟的定義、樣式規則)、`.claude/rules/tasks.md`
- `src/modules/tasks/lib/date.ts` 檔頭:日期一律是 `YYYY-MM-DD` 字串,`Date` 只當計算器、只用本地建構子與 getter
- 這是涉及 state 與 effect 的變更(高風險)。本卡已經列出做法,可以直接實作;做法需要偏離本卡時停下來寫進回報。

## 可以改的檔案

- `src/modules/tasks/lib/date.ts`、`src/modules/tasks/lib/date.test.ts`
- `src/modules/tasks/lib/useToday.ts`(新增)
- `src/modules/tasks/components/ThreeColumnLayout.tsx`、`MonthCalendar.tsx`、`DueDateDialog.tsx`
- 從 `ThreeColumnLayout` 到 `DueDateDialog` / `MonthCalendar` 之間的中間元件(例:`TaskDetail.tsx`、`DueDateMenu.tsx`、`TaskItem.tsx`、`CategoryColumn.tsx`):只能加一個 `today` prop 往下傳,不改其他行為
- `docs/tasks/backlog.md`,以及 `docs/tasks/` 裡描述上述元件的段落

## 不能改的檔案

- `src/modules/finance/`、`src/app/finance/`、`src/app/api/`、`packages/`、`src/platform/`
- `src/modules/tasks/server/`、`src/modules/tasks/db/`、任何 migration
- `src/app/globals.css`、任何 `.module.css`(這個任務不需要改樣式)
- `AGENTS.md`、`CLAUDE.md`、`.claude/rules/`

## 完成條件

- 先跑 `npx next typegen`,再讓 `npx tsc --noEmit`、`npm run lint`、`npm test` 全過。
- 在你的分支上 commit(訊息前綴 `tasks:`,英文)。
- 在本卡底部寫回報。

## 回報(Gemini 填寫)

- 第 1 步的結論(hydration 警告有 / 沒有,怎麼確認的):
  - **沒有 hydration 警告**。
  - 確認方式:
    1. 檢查 `PageSkeleton.tsx` 與 `TaskListSkeleton.tsx` 原始碼,確認皆為純靜態結構,沒有讀取 `Date`、`todayIso()`、`useSearchParams` 或亂數。
    2. 執行 `npm run build` 後檢查 `.next/server/app/tasks.html`,確認 `<Suspense>` 邊界內輸出 `<template data-dgst="BAILOUT_TO_CLIENT_SIDE_RENDERING"></template>` 與 `PageSkeleton` 的靜態 HTML,`ThreeColumnLayout` 不在伺服器端預先渲染日期。
    3. 執行 `npm run start` 並以瀏覽器開啟 `/tasks`,確認頁面正常載入且瀏覽器 console 無任何 React hydration 警告或錯誤。
- 做了什麼(每個檔案一行):
  - `src/modules/tasks/lib/date.ts`:新增純函式 `msUntilNextLocalMidnight(now: Date): number`,僅使用本地 `Date` 建構子與本地 getter 計算到下一個本地午夜的毫秒數。
  - `src/modules/tasks/lib/date.test.ts`:新增 `msUntilNextLocalMidnight` 的單元測試(涵蓋一般時刻、23:59:59、夏令時間切換當天)。
  - `src/modules/tasks/lib/useToday.ts`:新增 `useToday` hook,回傳今日 `YYYY-MM-DD`,以 `setTimeout(msUntilNextLocalMidnight(new Date()))` 在午夜更新並排程下一次,於 `visibilitychange` 變為 `visible` 時重算並重設排程,卸載時清除計時器與事件監聽。
  - `src/modules/tasks/components/ThreeColumnLayout.tsx`:改用 `useToday()` 取得 `today`,在 `stepHabit` 中改用同一個 `today`,並把 `today` 傳給 `TaskList` 與 `TaskDetail`(`CategoryColumn` 原本已收 `today`)。
  - `src/modules/tasks/components/TaskList.tsx`:新增 `today: string` prop 並往下傳給 `NewTaskForm`。
  - `src/modules/tasks/components/NewTaskForm.tsx`:新增 `today: string` prop 並往下傳給 `DueDateMenu`。
  - `src/modules/tasks/components/DueDateMenu.tsx`:新增 `today: string` prop 並往下傳給 `DueDateDialog`。
  - `src/modules/tasks/components/TaskDetail.tsx`:新增 `today: string` prop 並往下傳給 `DueDateDialog`。
  - `src/modules/tasks/components/DueDateDialog.tsx`:新增 `today: string` prop 取代內部的 `todayIso()` 呼叫,並將 `today` 傳給兩處 `MonthCalendar`。
  - `src/modules/tasks/components/MonthCalendar.tsx`:新增 `today: string` prop 取代內部的 `todayIso()` 呼叫。
  - `docs/tasks/backlog.md`:移除「已知問題」中已不存在的 `CategoryColumn`「今天」hydration 不一致項目。
  - `docs/tasks/ui/layout.md`:在「三欄」章節補述 `ThreeColumnLayout` 以 `useToday()` 取得 `today` 並往下傳的資料流。
- 沒做什麼、為什麼:
  - 未修改 `TaskItem.tsx`、`DueDateTrigger.tsx`、`TaskDetail.tsx` 內對 `isOverdue`、`formatListDate`、`formatListDay` 的呼叫方式(這些函式在省略第二參數時仍使用預設參數 `today: string = todayIso()`):因任務卡規定中間元件「只能加一個 `today` prop 往下傳,不改其他行為」,且要求只將 `MonthCalendar`、`DueDateDialog` 改為從 props 收 `today`。當 `useToday()` 在跨日觸發 `ThreeColumnLayout` 重新渲染時,上述元件也會隨之重新渲染。
- 疑問:
  - 是否需要在後續任務將 `DueDateTrigger.tsx`、`TaskItem.tsx`、`TaskDetail.tsx` 呼叫 `isOverdue` / `formatListDate` / `formatListDay` 時也顯式傳入 `today` prop,並移除 `date.ts` 中這些格式化函式的 `today = todayIso()` 預設參數?
- tsc / lint / test 結果:
  - `npx next typegen`:通過(`Types generated successfully`)
  - `npx tsc --noEmit`:通過(0 errors)
  - `npm run lint`:通過(0 warnings / 0 errors)
  - `npm test`:通過(397 tests, 59 suites, 0 failures)
