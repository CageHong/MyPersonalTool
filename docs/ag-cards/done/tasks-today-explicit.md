# 開發任務:tasks 的日期顯示一律明確傳入 today(tasks-today-explicit)

**排在 `home-entry` 之後做**(一次一個開發任務)。

## 0. 準備(第一步)

```bash
git switch -c gemini/tasks-today-explicit main
```

- 只在這個 worktree(`~/Developer/TT/gemini/personal-tools`)工作。資料夾預設指向旁邊的 `~/Developer/TT/gemini/personal-tools-data/`(假資料)。不要設定 `PERSONAL_TOOLS_DATA_DIR`、`FINANCE_DB_PATH`、`PACR_DATA_DIR`,不要開啟這個 worktree 以外的任何路徑。
- 規則照 `AGENTS.md`;本卡跟它衝突時以本卡為準。
- `main` 必須包含 `14e9137`(`fix-today` 的 merge);沒有的話先停下來在回報寫明。

## 目標

這是你在 `fix-today` 回報裡提的疑問,答案是「要」。`fix-today` 之後,`ThreeColumnLayout` 用 `useToday()` 得到唯一的 `today`,但還有幾處日期顯示靠函式的預設參數 `today = todayIso()` 自己讀時鐘。現在它們跨日仍會更新(元件沒有 `memo`,會跟著上層重新渲染),但「今天」的來源不只一個,之後誰加了 `memo` 就會出錯。做兩件事:

1. **拿掉預設參數**:`src/modules/tasks/lib/date.ts` 的 `isOverdue`、`formatListDay`、`formatListDate`、`formatShortDate`,`today` 參數改成必填(拿掉 `= todayIso()`)。`todayIso()` 本身保留(server 端與 `useToday` 在用)。
2. **呼叫端明確傳入**:tsc 會列出所有沒傳 `today` 的地方。目前已知:
   - `DueDateTrigger.tsx`:`isOverdue(value)`、`formatListDate(value)` → 新增 `today` prop
   - `TaskItem.tsx`:`isOverdue`、`formatListDate`、`formatListDay` → 新增 `today` prop
   - `TaskDetail.tsx`:`formatListDay(occurrenceDate)`(兩處)→ 用它已經有的 `today` prop
   - 把 `today` 從已經有它的上層往下傳:`TaskList.tsx` → `TaskItem`;`DueDateMenu.tsx`、`TaskDetail.tsx` → `DueDateTrigger`
   - 測試檔若有省略 `today` 的呼叫,補上固定的日期(不要在測試裡呼叫 `todayIso()`)
3. **文件**:`docs/tasks/ui/layout.md` 描述 `today` 資料流的那段(`fix-today` 加的),補一句「日期顯示的函式不讀時鐘,一律從 props 收 `today`」。

## 背景(相關規則、文件)

- `CLAUDE.md`、`.claude/rules/tasks.md`
- `src/modules/tasks/lib/date.ts` 檔頭:日期一律是 `YYYY-MM-DD` 字串
- 只是把值往下傳、不改任何顯示結果。做法需要偏離本卡時停下來寫進回報。

## 可以改的檔案

- `src/modules/tasks/lib/date.ts`、`src/modules/tasks/lib/*.test.ts`
- `src/modules/tasks/components/DueDateTrigger.tsx`、`TaskItem.tsx`、`TaskDetail.tsx`、`TaskList.tsx`、`DueDateMenu.tsx`
- tsc 指出還有其他呼叫端時,那些檔案也可以改,但只能做「傳入 `today`」這件事;在回報列出
- `docs/tasks/ui/layout.md`

## 不能改的檔案

- `src/modules/tasks/server/`、`src/modules/tasks/db/`、任何 migration
- `src/modules/finance/`、`src/app/`、`packages/`、`src/platform/`
- `src/app/globals.css`、任何 `.module.css`
- `AGENTS.md`、`CLAUDE.md`、`.claude/rules/`

## 完成條件

- 先跑 `npx next typegen`,再讓 `npx tsc --noEmit`、`npm run lint`、`npm test` 全過。
- `git grep -n "todayIso()" -- src/modules/tasks/components` 沒有結果;`date.ts` 裡沒有 `= todayIso()` 的預設參數。
- 在你的分支上 commit(訊息前綴 `tasks:`,英文)。
- 在本卡底部寫回報。

## 回報(Gemini 填寫)

- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 疑問:
- tsc / lint / test 結果:
