# 審查報告:review-finance-import

## 檢查指令結果

- `npx tsc --noEmit`:結束碼 2(共 22 個錯誤,分布在 `src/app/` 底下的 15 個檔案,皆為 worktree 尚未產生 `.next/types` 導致的 `TS2304: Cannot find name 'RouteContext'` 與 `TS2304: Cannot find name 'LayoutProps'`;本次審查範圍 `src/modules/finance/`、`src/platform/`、`packages/statement-parsers/` 與 `src/modules/tasks/` 為 0 error、0 warning)。
- `npm run lint`:結束碼 0(0 error、0 warning)。
- `npm test`:結束碼 0(374 tests、58 suites、374 pass、0 fail、0 skipped、0 warning,耗時約 1.2s)。

## 必須修正

### 1. `mergeParseResults` 未區分「同一檔案內的重複 ID」與「跨檔案的重疊 ID」,導致單檔內的重複 ID 被靜默去重且 `planImport` 的重複 ID 檢查在 CLI 失效
- 位置:`src/modules/finance/server/import/index.ts:268-293`、`src/modules/finance/tools/import-statement.ts:58-71,123`
- 證據:
  - `planImport`(`src/modules/finance/server/import/index.ts:192-195`)設有:
    ```ts
    if (seen.has(pending.externalId)) {
      fail(`檔案裡 ID 重複:${pending.externalId}`)
      continue
    }
    ```
    且 `import.test.ts:268-292` 直接對 `planImport` 驗證同一份檔案出現兩筆相同 ID 時會列入 `plan.errors` 並以 `ImportBlockedError` 阻擋套用。
  - 然而 `tools/import-statement.ts:58` 在呼叫 `planImport` 前(包含只給 1 個檔案時)一律先呼叫 `mergeParseResults(results)`。
  - `mergeParseResults`(`src/modules/finance/server/import/index.ts:279-291`)以單一 `kept` Map 處理所有交易,沒有檢查 `first.file === file`,也沒有保留所有同簽章重疊列的行號:
    ```ts
    const first = kept.get(tx.externalId)
    if (!first) {
      kept.set(tx.externalId, { tx, file })
    } else if (signature(first.tx) !== signature(tx)) {
      kept.delete(tx.externalId)
      conflicts.set(tx.externalId, {
        externalId: tx.externalId,
        lines: [
          { file: first.file, line: first.tx.line },
          { file, line: tx.line },
        ],
      })
    }
    ```
- 觸發情境 / 影響:
  1. **同一份檔案內出現兩列相同 ID 且簽章相同**:`mergeParseResults` 會靜默丟棄第二列,`planImport` 只收到一列,`plan.errors` 為空,不會報「檔案裡 ID 重複」,加 `--apply` 時會直接寫入資料庫。
  2. **單一檔案(`files.length === 1`)內出現兩列相同 ID 但內容不同**:`mergeParseResults` 將兩列都從 `merged.transactions` 移除並放入 `conflicts`;`plan.errors` 為 0,且 `tools/import-statement.ts:123` 因 `if (files.length > 1)` 不印出衝突筆數,使報告開頭摘要顯示 `無法處理:0`。
  3. **三個以上檔案重疊時遺漏衝突行號**:若檔案 1 與檔案 2 的同一個 `externalId` 簽章相同、檔案 3 簽章不同,檔案 2 被處理時未記錄進 `kept`,到檔案 3 觸發衝突時 `conflict.lines` 只會列出檔案 1 與檔案 3,遺漏檔案 2。
- 最小修正:在 `mergeParseResults` 內為每個檔案維護各自的 `Set<string>` 記錄該檔案已出現過的 `externalId`;若同一 `externalId` 在**同一個檔案**重複出現,原樣保留進 `merged.transactions` 交由 `planImport` 報 `檔案裡 ID 重複`。跨檔案重疊時,將 `kept` 的值改為記錄 `lines: { file: number; line: number }[]`,簽章相同時追加 `{ file, line }`,簽章不同時把已累積的所有 `lines` 連同當前行一併移入 `conflicts`。
- 違反的規則:`docs/finance/import.md` §流程、§匯入計畫(「無法處理:沒有 ID、檔案裡 ID 重複…有任何一筆就整份不能套用」);本卡 §3.B(靜默吞掉資料異常、重複列邊界)。

### 2. `import-v2.ts` 用合併後的代表鍵檢查 `payeeMerges.into` 是否在 v2 出現過,當只有 `from` 出現而 `into` 未出現時會漏建 `into` 別名並導致 `verify-import.ts` 驗證失敗
- 位置:`src/modules/finance/tools/import-v2.ts:131-160`、`src/modules/finance/tools/verify-import.ts:149-156`
- 證據:
  - `import-v2.ts:131-144` 走訪 `rawPayees` 時,`payeeIdOf` 的鍵是 `key = canonical(raw) = mergeInto.get(norm(raw)) ?? norm(raw)`(即 `norm(merge.into)`),但寫入 `finance_payee_aliases` 與 `aliasSeen` 的是原始寫法 `alias = norm(raw)`:
    ```ts
    const key = canonical(raw)
    if (!payeeIdOf.has(key)) {
      const name = mergeName.get(key) ?? payeeDisplayName(raw, suffixes)
      payeeIdOf.set(
        key,
        Number(tx.insert(t.financePayees).values({ name, createdAt: now }).run().lastInsertRowid),
      )
    }
    const alias = norm(raw)
    if (!aliasSeen.has(alias)) {
      tx.insert(t.financePayeeAliases).values({ alias, payeeId: payeeIdOf.get(key)! }).run()
      aliasSeen.add(alias)
    }
    ```
  - 隨後在 `import-v2.ts:149-160`:
    ```ts
    for (const merge of config.payeeMerges ?? []) {
      const key = norm(merge.into)
      if (!payeeIdOf.has(key)) {
        fail(`import-v2.json 的 payeeMerges:into「${merge.into}」在 v2 的資料裡沒有出現過`)
      }
      for (const alias of merge.from.map(norm)) {
        if (aliasSeen.has(alias)) continue
        tx.insert(t.financePayeeAliases).values({ alias, payeeId: payeeIdOf.get(key)! }).run()
        aliasSeen.add(alias)
        extraAliases++
      }
    }
    ```
  - 而 `verify-import.ts:150-156` 檢查的是 `aliasTarget.get(withoutSuffix(fold(merge.into)))` 必須存在於 `finance_payee_aliases`。
- 觸發情境 / 影響:若 `import-v2.json` 的某組 `payeeMerges` 中,v2 資料庫的交易只出現過 `from` 裡的寫法、未出現過 `into` 自己的寫法,`canonical(from)` 會把 `norm(merge.into)` 塞進 `payeeIdOf`,使 `import-v2.ts:151` 的 `!payeeIdOf.has(key)` 不會報錯;但 `norm(merge.into)` 本身既不在 `rawPayees` 裡、也不在 `merge.from.map(norm)` 迴圈裡,因此不會寫入 `finance_payee_aliases`,最終在 `verify-import.ts:151` 因 `target === undefined` 驗證失敗而中止匯入。
- 最小修正:依 `config.example/import-v2.json` 的規則(「`into` 會成為顯示名稱,必須是 v2 的資料裡有的寫法」),在 `import-v2.ts` 先建立 `const rawAliases = new Set(rawPayees.map((r) => norm(String(r.payee))))`,並將第 151 行的檢查改為 `if (!rawAliases.has(key))`。
- 違反的規則:`src/modules/finance/config.example/import-v2.json`(「`into` 會成為顯示名稱,必須是 v2 的資料裡有的寫法」)。

## 建議改善

### 1. `planImport` 判斷既有入帳交易是否要補對象時使用 `findPayeeByText` 而非 `lookupPayee`,與 `resolvePayee` 及 `classifyDraft` 的解析順序不一致
- 位置:`src/modules/finance/server/import/index.ts:226-227`
- 證據:
  - `ledger/payees.ts:50-66` 定義 `lookupPayee` 的順序為「別名表有就用,沒有就找同名的收款人(`finance_payees.name`)」,與 `resolvePayee` 一致,且 `classifyDraft`(`server/import/index.ts:89`)已使用 `lookupPayee`。
  - 但 `planImport` 在 `server/import/index.ts:226-227` 仍呼叫只查 `finance_payee_aliases` 的 `findPayeeByText`:
    ```ts
    existing.payeeId === findPayeeByText(db, holder, options.payeeSuffixes) &&
    existing.payeeId !== findPayeeByText(db, sender, options.payeeSuffixes) &&
    ```
- 觸發情境 / 影響:若帳戶持有人的收款人名稱(`finance_payees.name`)與 `sender` 相同、但該寫法尚未在 `finance_payee_aliases` 建別名(且與 `Target name` 字面不同),`findPayeeByText(db, sender, ...)` 會回傳 `null`,使 `planImport` 誤列為 `payeeFix`;套用時 `resolvePayee` 則透過同名比對回到同一個 `existing.payeeId`,多做一次無實質變更的更新並計入 `payeesFixed`。反之,若持有人本身只有 `finance_payees.name` 而無對應 `holder` 別名,則會漏判要補對象。
- 最小修正:將 `src/modules/finance/server/import/index.ts:226-227` 的兩個 `findPayeeByText` 改為 `lookupPayee`。
- 違反的規則:無。

### 2. `createTransaction` 以 `Date.parse` 驗證 `occurredAt`,無法攔截 `2030-02-30` 等不存在的日曆日期
- 位置:`src/modules/finance/server/ledger/transactions.ts:39,52-54`
- 證據:
  ```ts
  const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$/
  ...
  if (!ISO_UTC.test(input.occurredAt) || Number.isNaN(Date.parse(input.occurredAt))) {
    fields.occurredAt = 'invalid'
  }
  ```
- 觸發情境 / 影響:V8 的 `Date.parse('2030-02-30T09:30:00+00:00')` 或 `Date.parse('2027-02-29T09:30:00Z')` 會自動進位到 3 月而回傳有效毫秒數(不是 `NaN`)。雖然 Wise CSV 解析器(`packages/statement-parsers/src/wise.ts:48-59`)有做 `Date.UTC` 年月日反查,但直接呼叫 `createTransaction` 傳入 `'2030-02-30T09:30:00+00:00'` 時會通過驗證並寫入資料庫。
- 最小修正:解析後額外檢查 `new Date(input.occurredAt).toISOString().slice(0, 10) === input.occurredAt.slice(0, 10)`。
- 違反的規則:`CLAUDE.md` §錯誤與驗證契約(業務驗證在 `server/` 唯一入口完成)。

### 3. `buildDraft` 未檢查分錄數量下限,當所有變動金額皆為 `0` 時會延遲到 `applyImport` 才拋出 `ValidationError`
- 位置:`src/modules/finance/server/import/draft.ts:43-48,83-85`
- 證據:
  ```ts
  const add = (accountId: number, currency: string, amount: number) => {
    if (amount === 0) return
    ...
  }
  ...
  if (postings.some((p) => p.amount === 0)) {
    throw new DraftError('金額互相抵銷,沒有可以記的分錄')
  }
  ```
- 觸發情境 / 影響:`add` 在 `amount === 0` 時直接返回、不放進 `postings`。若傳入 `buildDraft` 的 `PendingTransaction` 其 `movements` 為空或金額為 `'0.00'`(且無手續費),`postings` 為空陣列 `[]`,`postings.some((p) => p.amount === 0)` 為 `false`,`buildDraft` 不會丟 `DraftError`。這會使 `planImport` 將該列當成正常的新交易(`plan.errors` 為空),直到 `applyImport` 呼叫 `createTransaction` 時才拋出 `ValidationError({ postings: 'too_few' })`。
- 最小修正:將 `src/modules/finance/server/import/draft.ts:83` 改為 `if (postings.length < 2 || postings.some((p) => p.amount === 0))`。
- 違反的規則:`docs/finance/import.md` §匯入計畫(無法轉成分錄的列應在 `planImport` 列為 `errors`)。

### 4. `decide` 在配對到週期項目(`scheduled`)時未檢查項目的分類帳戶是否為 `expense`
- 位置:`src/modules/finance/server/classify/index.ts:174-188`
- 證據:
  ```ts
  if (match.status === 'matched') return assign(match.item.accountId, 'scheduled', match.item.id)
  if (match.status === 'ambiguous') result.ambiguousScheduled = match.itemIds
  ...
  const rule = ctx.payeeRules.get(input.payeeId)
  if (isType(rule, 'expense')) return assign(rule!, 'rule')
  ```
  `finance_scheduled_transactions.account_id` 在 `schema.ts:343-345` 沒有檢查帳戶類型的 CHECK 或 trigger,而 `decide` 對 `rule` 與 `sourceRule` 都有檢查 `isType(..., 'expense')`,唯獨 `scheduled` 命中時直接回傳 `match.item.accountId`。
- 觸發情境 / 影響:若 `finance_scheduled_transactions` 的 `account_id` 指到非 `expense` 帳戶,付出的交易會被記到該帳戶。
- 最小修正:在 `src/modules/finance/server/classify/index.ts:181` 檢查 `isType(match.item.accountId, 'expense')`。
- 違反的規則:`docs/finance/classify.md` §決定的順序(「付出只會被記到支出分類」)。

## 需要更多資訊

無

## 對規則的疑問

- `docs/finance/import.md` §流程寫明 `mergeParseResults` 只以「種類、時間、金額、手續費、對方」(`tx.kind, tx.occurredAt, tx.movements, tx.fee, tx.counterparty`)判斷跨檔案同一 ID 是否衝突,但當 `counterparty` 為 `null` 時,`buildDraft` 會退回用 `reference` 作為對象(`payeeText: pending.counterparty ?? pending.reference`),且 `note` 與 `sourceCategory` 也會影響寫入的備註與自動分類結果(如 `import.test.ts:378-382` 測試兩份檔案的 `Category` 不同時不算衝突、直接取第一份檔案)。若分段匯出的兩份檔案在其中一份補寫了 Wise 的 `Note` 或改了 `Category`,目前依規則會靜默保留第一份檔案的值而忽略第二份。

## 已檢查、未發現問題的項目

- 寫入交易的表頭與分錄在同一個 DB transaction,提交前檢查每個幣別加總為零:確認 `src/modules/finance/server/ledger/transactions.ts` 的 `createTransaction` 全程包在 `db.transaction` 內,寫入前以 `unbalancedCurrencies` 檢查,寫入後提交前再查 `finance_v_unbalanced` 驗證,並由 `transactions.test.ts` 與 `import.test.ts` 覆蓋。
- 寫入交易與分錄只經過 `ledger/transactions.ts`,其他模組沒有直接寫交易相關的表:檢視 `src/modules/finance/` 全部檔案的 `insert` / `update` / `delete`,確認 `server/import/` 只呼叫 `createTransaction`、`setTransactionPayee` 與 `resolvePayee`,不直接寫 `finance_transactions` 或 `finance_postings`。
- 金額是最小貨幣單位的整數,十進位字串換算正確:檢查 `src/modules/finance/server/import/amounts.ts` 的 `toMinorUnits`,以字串切分與補零轉成整數、不經浮點乘法,小數位數超過 `exponent` 且非 0 時丟 `AmountError`,並以 `Number.isSafeInteger` 檢查極大值、處理 `-0.00` 為 `0`。
- 時間存 UTC ISO 8601:確認 `packages/statement-parsers/src/wise.ts` 的 `toUtcIso` 輸出 `YYYY-MM-DDTHH:MM:SS+00:00`,且 `transactions.ts` 驗證 `ISO_UTC` 正規表示式。
- 匯入不覆蓋既有交易:確認 `planImport` 對 `existingById` 命中的交易只計算 `payeeFix`(僅限 `kind === 'in'` 且原對象為帳戶持有人)與 `amountDiff`(僅回報),`applyImport` 對既有交易只呼叫 `setTransactionPayee`,不動分錄、分類與標籤。
- 匯入可重複執行:確認同一份檔案套用後,新交易的 `externalId` 與收款人別名均已寫入資料庫,第二次執行 `planImport` 時全部為 `existing` 且 `payeeFix` 為 `null`,`applyImport` 不做任何寫入(`import.test.ts:177-193,209-211`)。
- 自動分類只補未分類、不覆蓋使用者分類、順序符合 `finance.md`、對象歷史不含自動分類結果:確認 `planImport` 只對 `status === 'new'` 的交易呼叫 `classifyDraft`;`classify/index.ts` 的 `decide` 依 `scheduled` → `rule` → `payee_history` → `source_category` 順序決定付出分類、入帳只看 `source_category`、換匯不分類;`loadClassifyContext` 以 `USER_GIVEN_SOURCES = ['legacy', 'correction']`、非系統支出帳戶、`amount > 0` 篩選歷史。
- `classify` 只讀不寫;系統帳戶 id 一律經過 `getSystemAccounts`;餘額一律經過 `ledger/balances.ts`:以 `git grep` 檢查整個 `src/modules/finance/`,確認 `classify/` 只有 `select` 查詢與純函式、系統帳戶只由 `ledger/accounts.ts` 的 `getSystemAccounts` 取得、`tools/import-statement.ts` 印餘額時呼叫 `getAccountBalances`。
- 依賴方向符合規則:以 `git grep "from '"` 檢查 `packages/statement-parsers/`、`src/platform/`、`src/modules/finance/`、`src/modules/tasks/`,確認套件零外部依賴且不匯入 `src/`、`src/platform/` 不匯入任何模組、模組之間不互相匯入、`server/` 不匯入 Next.js 或碰 HTTP。
- `tools/verify-import.ts` 沒有匯入被驗證的實作:確認 `verify-import.ts` 只匯入 `node:fs` 與 `better-sqlite3`,自行以 SQL 與獨立的字串正規化邏輯驗證匯入結果。
- migration 檔案與測試符合平台規則:確認 `0002_category_source_rule.sql` 為 Drizzle Kit 產生的重建表 SQL、`_journal.json` 既有條目(`0000_init`、`0001_constraints`)的 `when` 未變動、`src/platform/migrations.ts` 在 transaction 外關閉外鍵並在套用後執行 `PRAGMA foreign_key_check`、且 `finance` 與 `tasks` 的 `db/migrations.test.ts` 種子皆覆蓋倒數第二版 schema 的所有資料表並通過測試。
- 試跑(不加 `--apply`)與多檔中途失敗的復原:確認 `tools/import-statement.ts` 未加 `--apply` 時只執行唯讀的 `planImport` 即結束返回;套用時先執行 `PRAGMA wal_checkpoint(TRUNCATE)` 並備份至 `finance.db.before-import`,且 `applyImport` 將所有寫入包在同一個 `db.transaction` 內,中途失敗時整批回滾(`import.test.ts:307-323`)。
- 測試有效性與虛構資料:檢查所有新增測試(`amounts.test.ts`、`import.test.ts`、`classify.test.ts`、`recurring.test.ts`、`payees.test.ts`、`transactions.test.ts`、`migrations.test.ts`),確認皆使用 `:memory:` 真實 SQLite 與虛構名稱/金額/日期,無 mock 核心邏輯。
- 複雜度:檢查新增的函式與型別,切分符合 `.claude/rules/finance.md` 的模組邊界(`ledger`、`import`、`classify`、`recurring` 與 `platform/migrations`),無冗餘轉呼叫層或未使用的型別。
