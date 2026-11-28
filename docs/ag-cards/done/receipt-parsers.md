# 開發任務:收據解析器套件(receipt-parsers)

## 0. 準備(第一步)

```bash
git switch -c gemini/receipt-parsers main
```

- `main` 必須包含 `f367596`;沒有的話先停下來在回報寫明。
- 只在這個 worktree 工作;不要開啟 worktree 以外的任何路徑(真實的收據檔案不給你,測試資料全部自己虛構)。
- 規則照 `AGENTS.md`;本卡跟它衝突時以本卡為準。

## 目標

新增套件 `packages/receipt-parsers`(`@personal-tools/receipt-parsers`):把兩家超市的收據匯出檔(JSON)解析成統一的「收據」資料。只做解析,不配對交易、不分類、不碰資料庫。使用端(之後的 finance 收據匯入)由主線做。

### 1. 套件的邊界(跟 `packages/statement-parsers` 一樣,先讀它的 `CLAUDE.md`)

- 全部是純函式:輸入是檔案內容(已經 `JSON.parse` 過的 `unknown`),輸出是資料。不讀寫檔案、不碰資料庫、不連網路、不讀時鐘。
- 零依賴(`package.json` 沒有 `dependencies`)。不匯入 `src/`,也**不匯入 `statement-parsers`**(兩個套件各自獨立;需要的十進位運算自己寫在 `src/decimal.ts`)。
- 只從 `src/index.ts` 匯出對外的東西。`next.config.ts` 的 `transpilePackages` 不用加(還沒有 Next.js 的程式匯入它)。
- 金額一律是十進位字串(`"1.40"`、`"-0.50"`),小數點是 `.`,兩位小數;不轉成浮點數做加總,不換成最小貨幣單位。
- 時間輸出 UTC,格式固定 `YYYY-MM-DDTHH:MM:SS+00:00`。
- 新增 `packages/receipt-parsers/CLAUDE.md`,照 `statement-parsers/CLAUDE.md` 的結構寫這個套件的規則(邊界、金額、型別、兩個來源的解讀規則、新增來源的步驟、測試)。

### 2. 型別(`src/types.ts`,對外的契約)

```ts
export type ReceiptSource = 'lidl_be' | 'ah_be'

export interface ReceiptItemLine {
  kind: 'item'
  position: number            // 在收據上的順序,從 1 起,item 與 discount 共用一個序列
  articleId: string | null    // 來源的商品代號(原文,不轉數字)
  name: string
  quantity: string            // 十進位字串;秤重是公斤(例 "1.082"),其他是件數("1"、"2")
  unit: 'piece' | 'kg'
  unitPrice: string | null    // 來源有給才填
  amount: string              // 這一行的金額(來源印出來的,不自己乘)
  taxCode: string | null      // 來源的稅別代號原文(例 Lidl 的 "B")
}

export interface ReceiptDiscountLine {
  kind: 'discount'
  position: number
  name: string
  amount: string              // 負數
  promotionId: string | null
}

export type ReceiptLine = ReceiptItemLine | ReceiptDiscountLine

export interface ParsedReceipt {
  source: ReceiptSource
  externalId: string          // 來源的收據 ID(原文)
  occurredAt: string          // UTC
  store: string | null        // 店名原文;來源沒有就 null
  currency: string            // 兩個來源都是 'EUR'
  total: string               // 收據總額
  payments: { method: string; amount: string }[]   // 來源沒有付款資訊就是空陣列
  lines: ReceiptLine[]
  balanced: boolean           // lines 的 amount 加總是否等於 total
  raw: unknown                // 這張收據在來源檔裡的原始物件,原樣保留
}

export type ReceiptSkipReason = 'deleted' | 'missing_detail' | 'invalid_amount' | 'invalid_date' | 'malformed'

export interface SkippedReceipt {
  externalId: string | null
  reason: ReceiptSkipReason
  detail: string
}

export interface ReceiptParseResult {
  source: ReceiptSource
  receipts: ParsedReceipt[]
  skipped: SkippedReceipt[]
}
```

- **折扣不分攤到品項**:折扣是獨立的一行,維持在收據上的順序。怎麼分攤是使用端之後的決定,這裡不做。
- 單張收據有問題時不丟錯誤、也不默默丟掉:放進 `skipped`。加總對不上的收據照樣輸出,`balanced: false`。
- 整個檔案的形狀不對(不是物件、缺 `tickets` / `receipts` 陣列)時丟 `ReceiptFormatError`。

### 3. 對外的函式(`src/index.ts`)

- `parseLidlReceipts(json: unknown): ReceiptParseResult`
- `parseAhReceipts(json: unknown): ReceiptParseResult`
- `detectReceiptSource(json: unknown): ReceiptSource | null`(Lidl:有 `tickets` 陣列且元素有 `ticket.htmlPrintedReceipt`;AH:有 `receipts` 陣列且元素有 `products`)
- `parseReceipts(json: unknown): ReceiptParseResult`(先偵測再呼叫對應的解析器;認不出丟 `ReceiptFormatError`)
- 型別與 `ReceiptFormatError`

### 4. Lidl(比利時,網站 lidl.be/mre 匯出的檔)

檔案形狀(只列會用到的欄位):

```json
{
  "fetchedAt": "...", "country": "BE",
  "summaries": [ { "id": "...", "date": "2026-03-07T14:05:12+00:00", "totalAmount": 9.87, "store": "..." } ],
  "tickets": [ { "ticket": {
      "id": "...", "date": "2026-03-07T14:05:12", "totalAmount": 0, "isDeleted": false,
      "store": { "name": "...", "locality": "..." },
      "htmlPrintedReceipt": "<html>...</html>"
  } } ]
}
```

- 只讀 `tickets[].ticket`;`summaries` 不用。`isDeleted: true` → `skipped`(`deleted`)。沒有 `htmlPrintedReceipt` → `skipped`(`missing_detail`)。
- **`ticket.totalAmount` 不可信**(實際上是 0),總額讀 HTML 裡 `data-receipt-total`(例 `"9.87"`,小數點是 `.`)。
- **時間**:`ticket.date` 沒有時區,是比利時當地時間(`summaries` 那邊標的 `+00:00` 也是錯的)。當成 `Europe/Brussels` 換成 UTC,要處理夏令時間(用 `Intl.DateTimeFormat` 算出那一刻的時差;測試至少各一筆冬令、夏令)。
- `store` = `ticket.store.name`(沒有就 null);`currency` 固定 `EUR`。
- `payments`:HTML 裡 `data-tender-description` 那個 span 的屬性值是付款方式,同一行最後的數字是金額;只有一種付款方式。
- 明細在 HTML 的 `<span class="purchase_list">` 裡、`<span class="purchase_summary">` 之前。每一行是一個 `<span>`,屬性與文字都要做 HTML entity 解碼:
  - `class="article"`:品項。屬性 `data-art-id`、`data-art-description`(名稱)、`data-unit-price`(例 `"1,29"`,小數點是逗號)、`data-art-quantity`(可能沒有 = 1;秤重是小數,例 `"1,082"`)、`data-tax-type`。**金額是文字最後「數字 + 空白 + 一個大寫字母(稅別)」的那個數字**。
  - **續行**:秤重的品項佔兩個 `article` span,第二個的文字是 `1,082 kg x 1,29 €/kg` 這種格式、結尾沒有「金額 + 稅別」。沒有結尾金額的 `article` span 不是新的品項,略過(不要把 `1,08`、`1,29` 誤當金額)。`unit`:有小數的 `data-art-quantity` 是 `kg`,其餘 `piece`。
  - `class="discount"`,或**沒有 class**、文字結尾是負數的 span:折扣。名稱是文字去掉結尾金額後修剪空白;`data-promotion-id` 有值才填 `promotionId`(空字串 = null)。
  - `class="currency"`:不是明細,略過。
- `purchase_summary` 裡的其他數字(件數、「這次省了多少」之類)**不算**明細也不算總額。
- 真實資料:45 張收據照這些規則,全部「品項 + 折扣 = `data-receipt-total`」。

虛構的明細片段(測試資料照這個結構自己組,名稱、數字都另外編):

```html
<span class="purchase_list"><span id="purchase_list_line_1" class="currency" data-currency="€">Bedrag in EUR                    &euro;  </span>
<span id="purchase_list_line_2" class="article" data-art-id="0011111" data-art-quantity="1,082" data-unit-price="1,29" data-tax-type="B" data-art-description="Fictieve appels">Fictieve appels                      1,40 B</span>
<span id="purchase_list_line_3" class="article" data-art-id="0011111" data-art-quantity="1,082" data-unit-price="1,29" data-tax-type="B" data-art-description="Fictieve appels">  1,082 kg x 1,29   €/kg  </span>
<span id="purchase_list_line_4" class="discount" data-promotion-id="900000001-BE-FICTIEF-1">     Lidl Plus korting                     -0,32</span>
<span id="purchase_list_line_5" class="article" data-art-id="7400001" data-art-quantity="2" data-unit-price="2,39" data-tax-type="B" data-art-description="Fictief brood">Fictief brood      2,39 B    2     4,78 B</span>
<span id="purchase_list_line_6">Korting                            -1,00</span>
</span><span class="purchase_summary"><span id="purchase_summary_2" data-receipt-total="4.86" data-promotion-id="">Totaal                3 art.  </span>
<span id="purchase_summary_4" data-tender-description="Betaalkaart">Betaalkaart                         4,86</span>
<span id="purchase_summary_6">U bespaarde                         1,32</span>
</span>
```

這段的結果:品項 `1.40`(kg、數量 `1.082`)、折扣 `-0.32`、品項 `4.78`(piece、數量 `2`)、折扣 `-1.00`;總額 `4.86`,`balanced: true`;付款 `Betaalkaart 4.86`;「U bespaarde 1,32」不出現在任何地方。

### 5. AH(比利時 Albert Heijn,app 的 GraphQL 匯出的檔)

```json
{
  "fetchedAt": "...",
  "summaries": [ { "id": "r1", "dateTime": "2026-03-07T14:05:00.000Z", "totalAmount": { "amount": 12.34 } } ],
  "receipts": [ {
    "id": "r1",
    "products": [ { "id": 123, "quantity": 2, "name": "FICTIEF BROOD", "price": { "amount": 1.99 }, "amount": { "amount": 3.98 } },
                  { "id": 456, "quantity": 1, "name": "FICTIEVE KAAS", "price": null, "amount": { "amount": 4.50 } } ],
    "discounts": [ { "name": "FICTIEVEKAAS", "amount": { "amount": -0.50 } } ],
    "payments": [ { "method": "PINNEN", "amount": { "amount": 7.98 } } ]
  } ]
}
```

- 時間與總額在 `summaries`(用 `id` 對),明細在 `receipts`。`dateTime` 是真的 UTC,只要換成固定格式。`receipts` 有、`summaries` 沒有的 → `skipped`(`missing_detail`);反過來也是。
- 金額在 JSON 裡是數字:轉成兩位小數的字串(`toFixed(2)`),轉回去不等於原值(超過兩位小數)→ `skipped`(`invalid_amount`)。
- 品項:順序照 `products`,接著是 `discounts`(AH 的折扣不跟品項綁定,名稱是縮寫,**不要**試著對到品項)。`articleId` = `String(id)`;`unit` 一律 `piece`;`unitPrice` = `price?.amount`;`taxCode` = null。
- `discounts` 可能是 `null`(= 沒有折扣)。`store` = null。`payments` 照原樣轉。
- 真實資料:105 張收據全部「品項 + 折扣 = 總額 = 付款」。

## 背景(相關規則、文件)

- `CLAUDE.md`(平台規則)、`packages/statement-parsers/CLAUDE.md`(套件的寫法照它)、`.claude/rules/finance.md` 的「拆分的標準」「測試與資料」。
- 主線的決策:收據存成收據表 + 品項表,連到既有的交易;折扣怎麼分攤、押金(leeggoed)怎麼記都還沒定,所以這裡原樣保留成獨立的行。

## 可以改的檔案

- `packages/receipt-parsers/`(新增,裡面的檔案都可以)
- `package-lock.json`(新增 workspace 時 `npm install` 自動改的部分)

## 不能改的檔案

- `src/`、`packages/statement-parsers/`、`next.config.ts`、根目錄 `package.json`(workspace 已經是 `packages/*`,不用改)
- `AGENTS.md`、`CLAUDE.md`、`.claude/rules/`、`docs/`

## 完成條件

- `npm install`(建立 workspace 連結)後,先跑 `npx next typegen`,再讓 `npx tsc --noEmit`、`npm run lint`、`npm test` 全過(根目錄的 `npm test` 已經會跑 `packages/*/src/**/*.test.ts`)。
- 測試至少涵蓋:上面兩段範例的完整結果;Lidl 的續行、沒有 class 的折扣、`isDeleted`、缺 HTML、夏令與冬令時間、`purchase_summary` 的數字不被算進去、加總對不上時 `balanced: false`;AH 的 `discounts: null`、`summaries` 與 `receipts` 對不上、超過兩位小數;偵測認不出、檔案形狀不對時丟 `ReceiptFormatError`。
- 把關鍵的判斷(續行、時區、折扣辨識)各改壞一次,確認有測試會失敗;結果寫進回報。
- 在你的分支上 commit(訊息前綴 `receipts:`,英文)。
- 在本卡底部寫回報。

## 回報(Gemini 填寫)

- 做了什麼(每個檔案一行):
  - `packages/receipt-parsers/package.json`: 新增零依賴 workspace 套件 `@personal-tools/receipt-parsers`，`exports` 指向 `./src/index.ts`。
  - `packages/receipt-parsers/CLAUDE.md`: 依 `statement-parsers/CLAUDE.md` 結構記錄邊界、金額與時間規則、Lidl/AH 解析規則、新增來源與測試規範。
  - `packages/receipt-parsers/src/types.ts`: 定義對外型別契約(`ReceiptSource`、`ReceiptLine`、`ParsedReceipt`、`SkippedReceipt`、`ReceiptParseResult`、`ReceiptFormatError`)。
  - `packages/receipt-parsers/src/decimal.ts`: 以 `BigInt` 分為單位實作十進位金額檢查、逗號小數正規化、數值轉兩位小數與加總比對。
  - `packages/receipt-parsers/src/date.ts`: 實作 `Europe/Brussels`(含冬令/夏令時間)與 UTC ISO 8601 轉 `YYYY-MM-DDTHH:MM:SS+00:00`。
  - `packages/receipt-parsers/src/html.ts`: 實作 HTML entity 解碼、span 屬性解析與非巢狀 span 擷取。
  - `packages/receipt-parsers/src/lidl.ts`: 實作比利時 Lidl 收據解析(略過 `isDeleted` / 缺 HTML / 秤重續行 / `currency` / `purchase_summary` 節省金額，支援無 class 折扣與 `balanced` 檢查)。
  - `packages/receipt-parsers/src/ah.ts`: 實作比利時 Albert Heijn 收據解析(`summaries`/`receipts` 以 `id` 配對、`discounts: null`、超過兩位小數進 `skipped`)。
  - `packages/receipt-parsers/src/detect.ts`: 實作 `detectReceiptSource` 與 `parseReceipts`。
  - `packages/receipt-parsers/src/index.ts`: 對外匯出函式、型別與 `ReceiptFormatError`。
  - `packages/receipt-parsers/src/{lidl,ah,detect,decimal}.test.ts`: 以全虛構測試資料涵蓋上述所有情境。
  - `package-lock.json`: `npm install --offline` 建立 workspace 連結的自動更新。
- 沒做什麼、為什麼:
  - 未修改 `next.config.ts`、`src/`、`packages/statement-parsers/` 與既有文件，依任務卡限制保留給主線。
- 疑問:
  - 無。
- 突變測試的結果:
  - 續行判斷(`lidl.ts` 略過無結尾金額的 `article` span 改為回報 `malformed`):`lidl.test.ts` 6 個測試中有 3 個失敗。
  - 折扣辨識(`lidl.ts` 停用無 `class` 且結尾為負數的折扣規則):`lidl.test.ts` 6 個測試中有 1 個失敗(`balanced` 變為 `false`)。
  - 時區換算(`date.ts` 移除 `Europe/Brussels` 時差扣除):`lidl.test.ts` 6 個測試中有 2 個失敗(冬令與夏令時間皆不符)。
- tsc / lint / test 結果:
  - `npx next typegen`、`npx tsc --noEmit --incremental false`、`npm run lint` 全過；`npm test` 452/452 全部通過(0 失敗、0 略過)。
- Commit: `1d8c083` (`receipts: add receipt-parsers package for Lidl BE and AH BE`) on branch `gemini/receipt-parsers`
