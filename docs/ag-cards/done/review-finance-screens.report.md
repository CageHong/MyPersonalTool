# 審查報告:review-finance-screens

## 檢查指令結果

- `npx next typegen`:結束碼 0(`✓ Types generated successfully`)。
- `npx tsc --noEmit`:結束碼 0(0 error、0 warning)。
- `npm run lint`:結束碼 0(0 error、0 warning)。
- `npm test`:結束碼 0(412 tests、58 suites、412 pass、0 fail、0 skipped、0 warning,耗時約 1.0s)。

## 必須修正

### 1. `list.ts` 的 `kindExpr` 將「帶手續費的轉帳」誤判為 `expense`(支出),違反 `docs/finance/transactions.md` 的交易類型規則
- 位置:`src/modules/finance/server/ledger/list.ts:97-106`
- 證據:
  - `docs/finance/transactions.md` §交易類型規定:
    > 交易不在表頭存種類,從分錄有哪些帳戶決定(照這個順序看,先符合的算):
    > 1. 有 `system:exchange` → `exchange` 換匯
    > 2. 有 `equity` → `opening` 開帳
    > 3. 同時有手續費以外的 `expense` 與 `income` → `mixed` 支出與收入
    > 4. 有手續費以外的 `expense` → `expense` 支出
    > 5. 有 `income` → `income` 收入
    > 6. 只有手續費 → `expense` 支出
    > 7. 只有資產、負債 → `transfer` 轉帳
    >
    > 手續費不決定類型:換匯、支出、轉帳都可能帶手續費。
  - 然而 `src/modules/finance/server/ledger/list.ts:97-106` 的 `kindExpr` 寫為:
    ```ts
    const expenseOther = has(sql`ka.type = 'expense' AND ka.id <> ${system.fee}`)
    const income = has(sql`ka.type = 'income'`)
    const kindExpr = sql`CASE
        WHEN ${has(sql`ka.id = ${system.exchange}`)} THEN 'exchange'
        WHEN ${has(sql`ka.type = 'equity'`)} THEN 'opening'
        WHEN ${expenseOther} AND ${income} THEN 'mixed'
        WHEN ${expenseOther} THEN 'expense'
        WHEN ${income} THEN 'income'
        WHEN ${has(sql`ka.id = ${system.fee}`)} THEN 'expense'
        ELSE 'transfer' END`
    ```
- 觸發情境 / 影響:當一筆在兩個資產或負債帳戶之間的轉帳同時帶有 `system:fee`(手續費)分錄時(例如銀行 A `-10100`、銀行 B `+10000`、`system:fee` `+100`),它沒有 `system:exchange`、沒有 `equity`、也沒有手續費以外的 `expense` 或 `income`,進入第 105 行時會因 `has(ka.id = system.fee)` 為真而被歸類為 `'expense'`,永遠走不到 `ELSE 'transfer'`。結果:
  1. 以 `kind=transfer` 篩選時會漏掉所有帶手續費的轉帳;以 `kind=expense` 篩選時反而會混入帶手續費的轉帳。
  2. 交易清單的「分類」欄會顯示「手續費」而非「轉帳」(`TransactionTable.tsx:66-70`)。
  3. `displayAmountOf`(`list.ts:209-216`)會因 `kind === 'expense'` 去加總支出分錄(手續費 `-100`),而非回傳轉帳應有的 `null`。
- 最小修正:區分「純手續費支出(只動到單一方向的資產/負債帳戶與 `system:fee`)」與「帶手續費的轉帳(同時有資產/負債帳戶流入 `amount > 0` 與流出 `amount < 0`,或涉及兩個以上不同的資產/負債帳戶)」;例如將第 105 行改為先判斷是否同時存在 `ka.type IN ('asset', 'liability') AND kp.amount > 0` 與 `ka.type IN ('asset', 'liability') AND kp.amount < 0` 為 `'transfer'`,否則有 `system.fee` 才歸為 `'expense'`。
- 違反的規則:`docs/finance/transactions.md` §交易類型(「手續費不決定類型:換匯、支出、轉帳都可能帶手續費」)。

### 2. `TransactionFilters` 在搜尋框 300ms debounce 期間點擊「清除篩選」不會清空搜尋框,且計時器到期時會把剛輸入的文字寫回網址
- 位置:`src/modules/finance/components/TransactionFilters.tsx:26-48,141-147`、`src/modules/finance/components/TransactionsPage.tsx:116-126,149`
- 證據:
  ```tsx
  const [text, setText] = useState(filter.q ?? '')
  const [syncedQ, setSyncedQ] = useState(filter.q)
  if (filter.q !== syncedQ) {
    setSyncedQ(filter.q)
    setText(filter.q ?? '')
  }
  ...
  useEffect(() => {
    const trimmed = text.trim() || undefined
    if (trimmed === latest.current.filter.q) return
    const timer = setTimeout(() => {
      latest.current.onChange({ ...latest.current.filter, q: trimmed }, 'replace')
    }, 300)
    return () => clearTimeout(timer)
  }, [text])
  ```
- 觸發情境 / 影響:
  1. 當網址原本沒有 `q`(`filter.q === undefined`、`syncedQ === undefined`)但有其他篩選條件(例如 `?account=3`)時,使用者在搜尋框輸入文字(此時 `text` 為 `'cafe'`,但尚未滿 300ms,網址的 `filter.q` 仍為 `undefined`),接著在 300ms 內點擊「清除篩選」:父元件 `clearFilter` 將網址改為 `/finance/transactions`,新 render 的 `filter.q` 依然是 `undefined`,因此 `filter.q !== syncedQ` 為 `false`,`text` 維持 `'cafe'` 不會被清空;更嚴重的是,`useEffect([text])` 的 300ms 計時器沒有因為 `onClear` 被取消,到期時會執行 `latest.current.onChange({ ...latest.current.filter, q: 'cafe' }, 'replace')`,把剛清除的篩選又覆寫為 `?q=cafe`。
  2. 當網址原本完全沒有篩選條件(`isFilterEmpty(filter) === true`)時,使用者在搜尋框輸入文字的前 300ms 內,`canClear` 仍為 `false`,「清除篩選」按鈕處於 `disabled` 狀態。
- 最小修正:在點擊「清除篩選」按鈕時呼叫 `setText('')` 清空本地搜尋框狀態(這會一併觸發 `useEffect([text])` 的 cleanup 清除 300ms 計時器,且重跑時因 `trimmed === undefined === latest.current.filter.q` 不再排程),並將清除按鈕的啟用條件改為 `canClear || text.trim() !== ''`。
- 違反的規則:`docs/finance/transactions.md` §篩選列(「搜尋框:輸入後停頓 300ms 更新網址(`router.replace`),外部網址變動時同步回輸入框」「清除篩選:設回預設值(`router.push`)」);本卡 §3.D(篩選變更與搜尋框 debounce 的互動)。

## 建議改善

### 1. `list.test.ts` 未涵蓋 `'mixed'`(支出與收入)交易類型、多幣別分錄「先加總再取整數」以及 `q` 搜尋的 `_` 與 `\` 萬用字元跳脫
- 位置:`src/modules/finance/server/ledger/list.test.ts:9-71,139-148,168-188`、`src/modules/finance/server/ledger/list.ts:15-17,102,191-216`
- 證據:
  - 突變測試 1:將 `src/modules/finance/server/ledger/list.ts:102` 的 `WHEN ${expenseOther} AND ${income} THEN 'mixed'` 改為 `'expense'` 後執行 `npm test`,412 個測試全數通過(0 fail)。`list.test.ts:9` 註解雖寫「虛構的帳本:每種交易類型至少一筆」,但 `freshDb()` 內只建立了 `opening`、`expense`(含純手續費)、`income`、`transfer`、`exchange`,沒有任何同時含非手續費 `expense` 與 `income` 的 `'mixed'` 交易。
  - 突變測試 2(對照):將 `list.ts:117` 的 `OR parent_id = ${filter.categoryId}` 拿掉時,`分類:選上層包含子分類,選子分類只有它自己` 失敗(expected `[3, 2]`, actual `[2]`)。
  - 突變測試 3(對照):將 `list.ts:145` 的 `t.id < ${cursor.id}` 改為 `t.id <= ${cursor.id}` 時,`keyset 分頁` 與 `兩頁之間帳本多了一筆最新的交易` 2 個測試失敗。
  - 此外,`displayAmountOf`(`list.ts:191-208`)支援同一筆交易有多條不同幣別分錄時先各自乘以匯率加總、最後才 `Math.round(total)`,但 `list.test.ts:168-178` 只測試單筆 GBP 分錄換算;`likePattern`(`list.ts:15-17`)跳脫了 `%`、`_`、`\` 三個字元,但 `list.test.ts:147` 只測了 `'100%'`。
- 觸發情境 / 影響:若未來修改 `kindExpr` 或 `displayAmountOf` 弄壞 `'mixed'` 判定、多筆外幣分錄加總順序、或 `_` / `\` 跳脫,現有測試不會失敗。
- 最小修正:在 `src/modules/finance/server/ledger/list.test.ts` 補上:(1) 一筆同時含非手續費支出與收入分錄的 `'mixed'` 交易(驗證 `kind === 'mixed'` 與 `displayAmount` 為收入減支出);(2) 一筆帶手續費的轉帳交易;(3) 同一筆交易含兩條外幣分錄且個別換算有 `.4` 小數、加總後進位的測試;(4) `q` 含 `_` 與 `\` 的測試。
- 違反的規則:本卡 §4(測試有效性:把關鍵分支改壞時測試應該要失敗)。

### 2. `TransactionsPage` 在 `loadMore` 或 `lookups` 請求失敗時無法重試、網址參數不合法時無法點「清除篩選」,且中止 `loadMore` 時可能殘留 `loadingMore` 狀態
- 位置:`src/modules/finance/components/TransactionsPage.tsx:58-106,142-150`
- 證據:
  1. `loadMore`(`TransactionsPage.tsx:89-106`)在開頭檢查 `if (!cursor || loadingMore === cursor || currentError) return`。當滑到底部載入下一頁因網路瞬斷失敗時,`setErrorState({ query, message: ... })` 使 `currentError` 非空,畫面底部雖顯示錯誤訊息與 `sentinelRef`,但因 `currentError` 阻擋,再次捲動無法觸發重試,畫面上也沒有重試按鈕。
  2. `lookups`(`TransactionsPage.tsx:58-66`)只在首次 mount 的 `useEffect(..., [])` 抓取一次;若初次載入時該請求失敗,`lookups` 永遠為 `null`,後續即使切換篩選條件讓 `list` 成功載入,第 153 行 `{list && lookups && (...)}` 仍不會渲染交易表格。
  3. 當網址列帶有不合法參數(例如 `/finance/transactions?from=2026-02-30`)時,`parsed.ok` 為 `false`,`filter` 退回 `EMPTY_FILTER`(`TransactionsPage.tsx:48`),使得第 149 行 `canClear={!isFilterEmpty(filter)}` 為 `false`,「清除篩選」按鈕被 `disabled`,使用者無法透過「清除篩選」按鈕清掉網址上的錯誤參數。
  4. 當 `loadMore` 進行中切換篩選條件時,第 70 行 `moreRequest.current?.abort()` 會中止下一頁請求,`loadMore` 的 `catch` 因 `controller.signal.aborted` 直接 `return` 而沒有執行 `setLoadingMore(null)`;若新篩選條件的第一頁請求失敗(只走 `catch` 設 `errorState`,未走 `then` 設 `loadingMore(null)`),`loadingMore` 會殘留舊 cursor。
- 最小修正:
  1. 在 `useEffect([query])` 開頭同步重設 `setLoadingMore(null)`(或在 `loadMore` 的 `finally` 中清掉對應 controller 的 `loadingMore`)。
  2. 將第 149 行改為 `canClear={!isFilterEmpty(filter) || !parsed.ok}`。
  3. 在錯誤區塊提供「重試」按鈕(重試時若 `!lookups` 一併重抓 `lookups`,若有 `list` 則清掉 `errorState` 並重跑 `loadMore` 或第一頁)。
- 違反的規則:無。

### 3. `ImportPage` 再次選取同一個修改後的檔案時不會觸發 `onChange`,且 `ImportReport` 的 `targetFees` 表格以 `externalId` 為 key 可能重複
- 位置:`src/modules/finance/components/ImportPage.tsx:81-88`、`src/modules/finance/components/ImportReport.tsx:169-176`
- 證據:
  1. `ImportPage.tsx:81-88`:
     ```tsx
     <input
       ref={inputRef}
       type="file"
       accept=".csv,text/csv"
       multiple
       className={styles.fileInput}
       onChange={(event) => selectFiles(event.target.files)}
     />
     ```
     未在選檔後將 `event.currentTarget.value = ''` 清空。當使用者預覽對帳單發現錯誤、修改磁碟上的同一個 CSV 檔案後,再點「選擇檔案」選取同一個路徑時,瀏覽器因 `input.value` 未變不會觸發 `onChange`;而若直接點「重新預覽」,瀏覽器持有的舊 `File` 物件在底層檔案被外部修改後呼叫 `file.text()` 會拋出 `NotReadableError`,被 `postForm`(`ImportPage.tsx:52`)當成 `{ code: 'NETWORK', message: '連不到伺服器' }` 顯示誤導訊息。
  2. `ImportReport.tsx:169-176`:
     ```tsx
     {summary.targetFees.map((row) => (
       <tr key={row.externalId}>
     ```
     `prepare.ts:185` 的 `targetFees` 直接取自 `parsed.transactions`,在 `planImport` 阻擋前可能包含同檔案重複 `externalId` 或缺 ID(`externalId: ''`)的列,會造成 React key 重複。
- 最小修正:在 `ImportPage.tsx` 的 `onChange` 讀取 `Array.from(event.currentTarget.files ?? [])` 後設定 `event.currentTarget.value = ''`;將 `ImportReport.tsx:170` 的 key 改為 `key={`${row.externalId}:${index}`}`。
- 違反的規則:無。

## 需要更多資訊

無

## 對規則的疑問

- `docs/finance/transactions.md` §表格規定:
  > 金額:支出、收入顯示分類那一側折合顯示幣別(`TWD`)後的整數金額(支出為負、收入為正)... 轉帳、換匯、開帳不顯示折合金額,只看下一欄的原幣分錄。
  而 §交易類型定義了第 3 種交易類型 `mixed`(同時有手續費以外的 `expense` 與 `income`,顯示為「支出與收入」)。規則未明確寫出 `mixed` 在「金額」欄應顯示折合金額還是像轉帳一樣留空(`null`);目前 `list.ts:209` 將 `mixed` 與 `expense`、`income` 一併計算折合金額(`-(expense + income)`)。

## 已檢查、未發現問題的項目

- **A. 匯入安全與資料庫寫入保護**:
  - 確認 `POST /api/finance/import` 未帶 `apply=1` 時(`src/app/api/finance/import/route.ts:24-28`)只呼叫 `prepareImportFromTexts`,不備份也不呼叫 `applyPreparedImport`。
  - 確認 `prepareImportFromTexts`(`src/modules/finance/server/import/prepare.ts:95-194`)全程只讀資料庫(`findAccountByName`、`planImport`、`getAccountBalances`、`fxRate`),無任何 `insert` / `update` / `delete`。
  - 確認 `applyPreparedImport`(`prepare.ts:196-205`)在任何 `canApply(prepared)` 為 `false`(`plan.errors.length > 0`、`merged.conflicts.length > 0`、或 `parsed.transactions.length === 0`)時立即拋出 `ImportBlockedError`(HTTP 400 `IMPORT_BLOCKED`),且寫入前先執行 `checkpointAndBackup(db)`(`PRAGMA wal_checkpoint(TRUNCATE)` 後複製檔案至 `<FINANCE_DB_PATH>.before-import`)。
  - 確認 `tools/import-statement.ts` 改為薄殼後仍完整支援 `--account`、`--apply`、檔案存在檢查、未知格式報錯、重複列與衝突列印、預覽結尾印「這是試跑,沒有寫入資料庫」以及 `--apply` 結尾印備份路徑與更新後餘額。
  - 確認匯入 API 的檔案大小上限(`MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_TOTAL_BYTES = 25 * 1024 * 1024`)、空檔案、不認識的 CSV 格式、找不到帳戶(`NotFoundError` → 404)與驗證錯誤(`ValidationError` → 400)皆在 `prepare.test.ts` 與 `route.ts` 完整處理。
- **B. 交易清單查詢、金額折算、匯率與分頁**:
  - 確認每個篩選條件(`from`、`to`、`account`、`category`、`tag`、`payee`、`uncategorized`、`q`、`kind`、`order`)在 `filter.ts` 與 `list.ts` 皆一致:上層分類篩選包含直接子分類(`WHERE id = ${filter.categoryId} OR parent_id = ${filter.categoryId}`)、`uncategorized` 同時涵蓋 `system:uncategorized_expense` 與 `system:uncategorized_income`、`q` 同時搜尋 `py.name`、`t.note`、`finance_payee_aliases.alias` 與 `fp.memo` 且不分大小寫並跳脫 `%`、`_`、`\`。
  - 確認日期區間以 `substr(t.occurred_at, 1, 10)` 比對 `YYYY-MM-DD`,涵蓋結束日當天 `23:59:59Z` 的交易(`list.test.ts:122-125`)。
  - 確認顯示金額(`displayAmountOf`)只取 `expense` / `income` 分錄並將符號翻轉(`-p.amount`,使支出為負、收入為正),多筆分錄先各自依交易日(`occurredAt.slice(0, 10)`)的 `fxRate` 換算成 `TWD` 加總後再 `Math.round(total)`,缺匯率時回傳 `displayAmount: null, fxMissing: true` 而非 `0` 或 `NaN`;`transfer`、`exchange`、`opening` 回傳 `displayAmount: null, fxMissing: false`。
  - 確認 keyset 分頁以 `(occurred_at, id)` 雙欄位嚴格不等式配對 `ORDER BY t.occurred_at DESC, t.id DESC`(或 `ASC`),以 `LIMIT limit + 1` 判斷 `hasMore`,並在 `parseCursor` 嚴格驗證游標格式與實際日曆日期。
  - 確認 `listTransactions` 先取當頁最多 51 筆表頭,再以 `inArray(transactionId, ids)` 批次取當頁分錄與標籤(共 3 次查詢 + 系統帳戶查詢),無 N+1 查詢。
- **C. 資產總覽**:
  - 確認餘額一律經過 `getAccountBalances(db)`(`src/modules/finance/server/ledger/balances.ts`),依群組(`groupId`、`groupName`、`groupSortOrder`)與帳戶 `sortOrder` 排序,未分組帳戶歸在最後的「其他」群組,封存帳戶(`isArchived`)已排除。
  - 確認換算總計使用今天(`new Date().toISOString().slice(0, 10)`)的 `fxRate`,各帳戶先以未取整的浮點數累加至群組小計與總計,只在最後顯示時 `Math.round`,避免逐項取整累積誤差(`overview.ts:75-115`)。
  - 確認任一有非零餘額(`balance !== 0`)的帳戶缺匯率時,所屬群組小計與總計皆設為 `totalTwd: null, fxMissing: true`,畫面顯示「缺匯率」而非加總一半的數字;餘額為 `0` 的外幣帳戶缺匯率時不觸發 `fxMissing`(`overview.ts:77-78`、`overview.test.ts:69-88`)。
- **D. 前端狀態、導覽與樣式規範**:
  - 確認 `FinanceSubNav` 使用 `<nav aria-label="財務導覽">`,依 `pathname === '/finance'` 或 `pathname.startsWith(item.href)` 標記 `aria-current="page"`,鍵盤 Tab 與焦點外框正常運作。
  - 確認 `TransactionsPage` 在篩選條件改變時透過 `useEffect` cleanup 呼叫 `controller.abort()` 與 `moreRequest.current?.abort()`,避免舊請求較晚回來覆蓋新結果。
  - 確認所有新增的 `.module.css`(`FinanceSubNav`、`OverviewPage`、`TransactionsPage`、`TransactionFilters`、`TransactionTable`、`ImportPage`、`ImportReport`)只使用 `src/app/globals.css` 定義的語意變數(`--color-*`、`--space-*`、`--text-*`、`--weight-*`、`--radius*`、`--font-*`、`--focus-ring-*`),無任何硬編色碼或 `--gray-*` 原始色階,所有數字欄皆套用 `font-variant-numeric: tabular-nums`。
- **E. 架構與模組邊界**:
  - 以 `git grep` 檢查所有 import 路徑,確認 `packages/statement-parsers/` 不匯入 `src/`、`src/platform/` 不匯入任何模組、`finance` 與 `tasks` 互不匯入、`src/modules/finance/server/` 不匯入 Next.js 或 React、`src/app/api/finance/` 與 `src/app/finance/` 只做參數讀取與轉呼叫、系統帳戶一律透過 `getSystemAccounts` 取得。
- **F. 隱私與真實資料隔離**:
  - 檢查 `60b52e6..0ffcb0c` 全部 53 個變更檔案與新增的測試(`filter.test.ts`、`list.test.ts`、`overview.test.ts`、`prepare.test.ts`),確認所有測試均使用 `:memory:` 資料庫與虛構帳戶/對象/金額,無任何真實姓名、帳號、交易紀錄或路徑寫入 repo。
