# 審查任務:finance 匯入預覽畫面與交易清單(review-finance-screens)

**這是審查任務,不是開發任務。** 本卡跟 `AGENTS.md` 衝突時以本卡為準:不寫程式、不 commit,只產出審查報告。
**排在 `fix-today` 之後做**(一次一個任務)。

## 0. 準備(第一步)

```bash
git switch -c gemini/review-finance-screens 999974a
```

- 只在這個 worktree(`~/Developer/TT/gemini/personal-tools`)工作。資料夾預設指向旁邊的 `~/Developer/TT/gemini/personal-tools-data/`(假資料)。不要設定 `PERSONAL_TOOLS_DATA_DIR`、`FINANCE_DB_PATH`、`PACR_DATA_DIR`,不要開啟這個 worktree 以外的任何路徑。
- 規則檔提到的 repo 外文件(`STATUS.md`、`DECISIONS.md`、`~/Documents/...`)你沒有權限,也不需要。

## 1. 審查範圍

```bash
git log --oneline 60b52e6..999974a
git diff 60b52e6..999974a -- . ':(exclude)src/modules/tasks' ':(exclude)docs/tasks'
```

主要是四個 commit:平台錯誤基底類別(`6a9d0ce`)、匯入預覽的畫面與 API(`371c6ff`)、唯讀的交易清單(`0ffcb0c`)、對象篩選與期間快捷(`999974a`)。`adde44f`、`e84ed6b` 只改文件,`14e9137` 是你做的 `fix-today`(上面的 diff 已排除 tasks),都可略過。需要時可以讀 diff 以外的相關程式碼。

## 2. 先讀的規則(審查的主要依據)

1. `CLAUDE.md`(平台規則:錯誤契約、API、樣式)
2. `.claude/rules/finance.md`
3. `docs/finance/import.md`、`docs/finance/transactions.md`
4. `docs/platform/decisions.md`

**已定案的決策不是審查對象**:伺服器篩選 + keyset 分頁、篩選條件放網址參數、一筆交易一列、畫面是 client component 呼叫 `/api/finance/...`、試跑與套用之間不存狀態(指紋)。程式**違反**這些才是問題;對規則本身的意見寫在「對規則的疑問」。
**配色不審**(rust 選取色與分類色的撞色另有任務)。

## 3. 優先檢查(依序)

### A. 專案不變量(違反一律是「必須修正」)
- 依賴方向:`src/platform/` 不匯入工具;`server/` 不碰 HTTP / Next.js;`lib/` 不匯入 `server/`;元件不匯入 `server/`。
- route handler 只解析請求、呼叫 `server/`、回 JSON;錯誤經過 `src/app/api/_lib/http.ts`,形狀是 `{ error: { code, message, fields? } }`。
- 交易清單:篩選規則只在 `ledger/list.ts`;網址參數名只在 `lib/transactions.ts`。系統帳戶 id 經過 `getSystemAccounts`。`list.ts`、`lookups.ts`、`tags/` 只讀。
- 匯入:命令列與 API 都只經過 `server/import/prepare.ts`;套用前備份;指紋不同時不寫入。
- 金額是最小貨幣單位的整數;折合金額多幣別先加總再取整數(`docs/finance/transactions.md`)。

### B. 正確性與靜默錯誤
- `listTransactions`:SQL 參數都經過綁定(沒有字串拼接使用者輸入);`q` 的 `%`、`_`、`\` 跳脫;cursor 解碼的各種壞輸入;同一時間多筆交易時的分頁;`asc` 的分頁;類型推導照 `transactions.md` 的順序(特別是帶手續費的換匯與轉帳)。
- `parseTransactionFilter`:不存在的日期(2 月 30 日)、`from > to`、負數或 0 的 id、超長 `q`。
- 對象篩選(`PayeePicker`):ARIA combobox 的屬性與鍵盤操作(方向鍵、Enter、Esc、Tab 離開)、滑鼠點選不會被 blur 吃掉、「常用」的排序與門檻;期間快捷(`lib/date.ts`)的月底、跨年、閏年。
- 畫面:換篩選條件時舊的請求有沒有被取消、舊回應會不會蓋掉新的資料;捲動自動載入會不會重複載入同一頁或停不下來;搜尋框打字的延遲與瀏覽器上一頁的同步;錯誤狀態能不能恢復。
- 匯入畫面:上傳的檔案與指紋重送的流程;錯誤訊息對應(`lib/api.ts`)。

### C. 測試是否有效
- 預期值來自規則 / 文件,不是照抄實作;把 `list.ts` 的某個條件改壞時,測試會失敗嗎(挑兩三個條件實際改改看,再改回來,不 commit)。
- 自己執行 `npx next typegen`、`npx tsc --noEmit`、`npm run lint`、`npm test`,把結果貼進報告。

### D. 複雜度(最後才看)
- 新增的函式、型別、檔案有沒有當下的用途。判斷標準:說得出「移除它的具體代價」,或指出它符合哪一條專案規則,就不算過度設計。
- 不提純風格偏好。

## 4. 禁止事項
- 不修改任何檔案(第 3 節 C 的暫時性修改要改回;本卡第 5 節的報告檔除外)、不 commit、不 merge。
- 不執行會寫入資料的指令:`--apply`、`finance:import-v2`、`finance:import-statement`、`finance:fx-update`、`*:db:migrate`。不在畫面上按「套用」。
- 沒有實際執行的測試不寫「通過」;無法確認的標「未驗證」。

## 5. 產出

寫到 `docs/handoff/review-finance-screens.report.md`,格式同 `review-finance-import.md` 第 5 節(檢查指令結果 / 必須修正 / 建議改善 / 需要更多資訊 / 對規則的疑問 / 已檢查、未發現問題的項目)。不要寫開場白、總結或稱讚;找不到問題的類別寫「無」。
