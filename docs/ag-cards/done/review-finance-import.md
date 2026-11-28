# 審查任務:finance 對帳單匯入與自動分類(review-finance-import)

**這是審查任務,不是開發任務。** 本卡跟 `AGENTS.md` 衝突時以本卡為準:不寫程式、不 commit,只產出審查報告。

## 0. 準備(第一步)

```bash
git switch -c gemini/review-finance-import d4105f8
```

- 只在這個 worktree(`~/Developer/TT/gemini/personal-tools`)工作。資料夾預設指向旁邊的 `~/Developer/TT/gemini/personal-tools-data/`(假資料)。不要設定 `PERSONAL_TOOLS_DATA_DIR`、`FINANCE_DB_PATH`、`PACR_DATA_DIR`,不要開啟這個 worktree 以外的任何路徑。
- 規則檔提到的 repo 外文件(`STATUS.md`、`DECISIONS.md`、`~/Documents/...`)你沒有權限,也不需要:repo 內的規則已經完整。不要要求讀它們。

## 1. 審查範圍

```bash
git log --oneline 6714c32..d4105f8
git diff 6714c32..d4105f8 -- . ':(exclude)src/modules/finance/drizzle/meta'
```

共 5 個 commit:匯入經過 ledger、多檔匯入與收款人合併、匯入時自動分類、migration 檢查,以及一個只改文件的 commit(`b3b8dbf`,可略過)。`drizzle/meta/` 是 Drizzle Kit 產生的快照,不審。需要時可以讀 diff 以外的相關程式碼。

## 2. 先讀的規則(審查的主要依據)

1. `CLAUDE.md`(平台規則)
2. `.claude/rules/finance.md`(finance 規則)
3. `docs/finance/import.md`、`docs/finance/classify.md`
4. `docs/platform/decisions.md`

**已定案的決策不是審查對象。** 技術選型(Drizzle、better-sqlite3、單一 Next.js app、`node --test`)、模組切分、規則檔裡寫明的做法都不要提議更換。程式**違反**這些規則才是問題;你認為某條規則本身不好,寫在報告的「對規則的疑問」,不要列成問題。

## 3. 優先檢查(依序)

### A. 專案不變量(違反一律是「必須修正」)
- 寫入交易:表頭與分錄在同一個 DB transaction,提交前檢查每個幣別加總為零。
- 寫入交易與分錄只經過 `ledger/transactions.ts`;其他模組沒有直接寫交易相關的表。
- 金額是最小貨幣單位的整數;沒有浮點金額進到資料庫。十進位字串 → 整數的換算正確(負數、小數位數與 `exponent` 不同、極大值)。
- 時間存 UTC ISO 8601。
- 匯入不覆蓋既有交易(分類、標籤、拆分、分錄都不動),唯一例外是規則寫明的「對象是帳戶持有人自己 → 換成匯款人」。
- 匯入可重複執行:同一份檔案套用兩次,第二次不寫任何東西。
- 自動分類只補未分類、不覆蓋使用者分類;順序照 `finance.md`;對象歷史不把自動分類的結果算進去。
- `classify` 只讀不寫;系統帳戶 id 一律經過 `getSystemAccounts`;餘額一律經過 `ledger/balances.ts`。
- 依賴方向:模組不互相匯入;`src/platform/` 不匯入模組;`packages/` 不匯入 `src/`;`server/` 不碰 HTTP / Next.js。
- `tools/verify-import.ts` 沒有匯入被驗證的實作。
- migration:沒有手改產生出來的 migration;已套用的 migration 的 `_journal.json` `when` 沒被改;`migrations.test.ts` 的種子符合倒數第二版 schema。

### B. 正確性與靜默錯誤
- 用預設值(`?? 0`、`|| ''`)、可選鏈或空 `catch` 把本該報錯的資料異常吞掉。
- 邊界:空檔案、重複列、缺欄位、零金額、跨幣別、同一天同金額的去重碰撞。
- 部分失敗:多檔匯入中途失敗時,已寫入的部分怎麼處理;試跑(不加 `--apply`)是否真的不寫入。
- 錯誤用 `ValidationError` / `NotFoundError`,沒有自創錯誤碼。

### C. 測試是否有效
- 預期值來自規則 / 需求,不是照抄實作;程式壞掉時測試會失敗。
- 不變量(加總為零、重複執行不寫入、不覆蓋使用者分類)有測試直接驗證。
- 沒有把關鍵邏輯 mock 掉;測試資料是虛構的。
- 自己執行 `npx tsc --noEmit`、`npm run lint`、`npm test`,把結果(含 warning 數)貼進報告。

### D. 複雜度(最後才看)
- 新增的函式、型別、檔案有沒有當下的用途;純轉呼叫層、結構相同只是名稱不同的型別。
- 判斷標準:說得出「移除它的具體代價」,或指出它符合哪一條專案規則(例如模組切分標準),就不算過度設計。
- 不提純風格偏好(格式、命名口味)。

## 4. 禁止事項
- 不修改任何檔案(本卡第 5 節的報告檔除外)、不 commit、不 merge。
- 不執行會寫入資料的指令:`--apply`、`finance:import-v2`、`finance:import-statement`、`finance:fx-update`、`*:db:migrate`。
- 沒有實際執行的測試不寫「通過」;無法確認的標「未驗證」,不要猜。

## 5. 產出

寫到 `docs/handoff/review-finance-import.report.md`,格式:

```
# 審查報告:review-finance-import

## 檢查指令結果
tsc / lint / test 的實際輸出摘要

## 必須修正
### 1. <一句話標題>
- 位置:檔案:行號
- 證據:相關程式碼或推理
- 觸發情境 / 影響:什麼輸入會出錯、錯成什麼
- 最小修正:
- 違反的規則:(若有,寫規則檔與段落)

## 建議改善
(同上格式)

## 需要更多資訊
(說明缺什麼資訊才能判斷)

## 對規則的疑問
(可省略)

## 已檢查、未發現問題的項目
列出第 3 節中檢查過且沒問題的項目,一行一項,寫你怎麼確認的
```

不要寫開場白、總結或稱讚。找不到問題的類別就寫「無」,不要為了湊數提出問題。
