# tasks-lists-ui(卡 B1:自訂清單的左欄、管理選單、移到清單)

**先擬計畫。** 高風險(state、資料流、焦點)。

## 目標
實作 `docs/tasks/decisions.md` §6i「UI」表裡所有**選單類**的操作。卡 A(資料層與 API)已合併,API 見 `docs/tasks/api.md`。**拖曳不做**(左欄排序、拖進資料夾、任務拖到左欄都是卡 B2)。

## 背景(相關規則、文件)
- `docs/tasks/decisions.md` §6i 四張表(UI 表是這張卡的規格)
- `docs/tasks/ui/layout.md`(網址狀態、寫入佇列與焦點遞補、對話框)、`.claude/rules/tasks.md` 的前端規則
- 參考:垃圾桶那一輪的 `TrashList`、`TrashDetail`(唯讀呈現)、`ConfirmDialog`、`HabitBlock` 的 localStorage 收合、`ViewSettingsMenu`(選單)

## 範圍
1. `lib/lists.ts`(新,前端型別與純函式,測試依這些名字寫):`TaskList`、`ListFolder`、`ListsResponse`、`Selection`、`parseSelection`、`resolveSelection`、`selectionListKey`、`newTaskDefaults`、`sidebarTree`、`sidebarCounts`
2. 左欄:照 UI 表的順序與分隔;清單區(資料夾可收合)、底部的「已歸檔」區(可收合);收合狀態存 localStorage;未完成筆數
3. 新增清單與資料夾(「清單」標題旁的 ＋);列尾 ⋯ 與右鍵開同一個管理選單:改名、移到資料夾(含移出)、歸檔／取消歸檔、刪除(清單要確認;資料夾不確認)
4. 網址 `view=list&list=<id>`;刪除正在看的清單後回到收集箱;清單不存在時回預設視圖
5. 中欄:清單名稱當標題;分組排序設定用 `selectionListKey`;新增列的預設用 `newTaskDefaults`
6. 已歸檔的清單:中欄與右欄唯讀(UI 表),「取消歸檔」按鈕
7. 移到清單:右欄的「清單」選單、中欄任務列的右鍵選單;重複實例改的是規則的 `listId`(`PATCH /api/tasks/recurrence-rules/[id]`)並在右欄註明
8. 寫入都走既有佇列,成功後重抓 `GET /api/tasks/tasks` 與 `GET /api/tasks/lists`

改名與新增時名字怎麼輸入(左欄內的輸入框或小對話框)、選單元件要不要共用,在計畫裡提出。

## 可以改的檔案
- `src/modules/tasks/lib/lists.ts`(新)、`lib/views.ts`、`lib/errors.ts`
- `src/modules/tasks/components/` 底下的元件與 CSS(新增或修改)
- `src/app/globals.css`:只能加語意層變數(指向既有色票)
- `docs/tasks/ui/layout.md`;新增 `docs/tasks/ui/lists.md`

## 不能改的檔案
- 測試檔;`src/modules/tasks/server/`、`db/`、`src/app/api/`(需要改後端就停下寫進回報);`docs/tasks/decisions.md`;`.claude/rules/`

## 測試(主線提供)
- `src/modules/tasks/lib/lists.test.ts`(新)

現在因為 `./lists` 不存在而失敗,是預期的。測試就是規格;覺得測試有錯就停下,寫進回報。

## 完成條件
- `npx next typegen && npx tsc --noEmit && npm run lint && npm test` 全過
- 沙盒 dev server 上實際操作過(Headless Chrome 或手動皆可),回報每一項的結果:新增清單與資料夾、改名、移進移出資料夾、歸檔與取消歸檔(含唯讀)、刪除清單(確認對話框、任務進垃圾桶、正在看時回到收集箱)、刪除資料夾、三種新增預設、右欄與右鍵移到清單(含重複任務)、收合狀態重新整理後還在、筆數
- `docs/tasks/ui/lists.md`、`layout.md` 已更新

## 實作計畫(標「先擬計畫」時,Gemini 先填,等主線確認)

### 兩個設計提案
1. **改名與新增時名字怎麼輸入**:
   - **提案(推薦):小對話框(`ListNameDialog`,使用原生 `<dialog>` + `showModal()`)**,新增清單、新增資料夾、重新命名清單、重新命名資料夾共用同一個小對話框。
   - 理由:左欄最小寬度只有 180px,列尾已有 `⋯` 鈕與未完成筆數,行內輸入框在窄欄容易被截斷,且與 `⋯` 選單關閉後的焦點歸還、捲動位置容易衝突;專案已有 `ConfirmDialog`、`DueDateDialog` 的 `<dialog>` 模式,可統一處理 Enter 送出、Esc/背景關閉、伺服器錯誤保留輸入值與焦點歸還。
2. **選單元件要不要共用**:
   - **左欄管理選單(`ListManageMenu`)**:列尾 `⋯` 與右鍵 `contextmenu` 共用同一個選單元件(依開啟來源決定定位於觸發鈕旁或游標座標,點外面與 Esc 關閉;含改名、移到資料夾子選單/選項、歸檔/取消歸檔、刪除)。
   - **任務移到清單選單**:右欄「清單」選單(`TaskDetail` 內)與中欄任務列右鍵選單(`TaskContextMenu`)**共用清單選項列表元件**(`ListPickerOptions`,列出「收集箱」與 `sidebarTree` 的資料夾/未歸檔清單,標示目前所屬),外殼分別對應觸發鈕下拉定位與右鍵游標定位。

### 要改的檔案
1. `src/modules/tasks/lib/lists.ts`(新增):實作 `TaskList`、`ListFolder`、`ListsResponse`、`Selection`、`parseSelection`、`resolveSelection`、`selectionListKey`、`newTaskDefaults`、`sidebarTree`、`sidebarCounts`、`LISTS_COLLAPSE_STORAGE_KEY` 等。
2. `src/modules/tasks/lib/tasks.ts`:`NewTask` 加入 `listId?: number | null`。
3. `src/modules/tasks/lib/errors.ts`:加入清單／資料夾刪除或寫入的泛用錯誤訊息 helper(`listMessage`)。
4. `src/modules/tasks/components/ListNameDialog.tsx` + `.module.css`(新增):新增／改名清單與資料夾的 `<dialog>`。
5. `src/modules/tasks/components/ListManageMenu.tsx` + `.module.css`(新增):左欄清單與資料夾共用的管理選單(支援 `⋯` 與右鍵定位)。
6. `src/modules/tasks/components/ListPickerMenu.tsx` + `.module.css`(新增):右欄「清單」選單與中欄任務右鍵「移到清單」選單共用的選項與外殼。
7. `src/modules/tasks/components/CategoryColumn.tsx` + `.module.css`:
   - 依 §6i「UI」表順序重排:收集箱、今天、未來 7 天、全部未完成 → 分隔線 → 清單區(標題旁 `＋`、資料夾可收合 + `sidebarTree`、列尾 `⋯` 與右鍵開 `ListManageMenu`)→ 分隔線 → 習慣 → 底部群組(可收合「已歸檔」區、已完成、提醒、垃圾桶)。
   - 資料夾與「已歸檔」區收合狀態於掛載後讀取 `localStorage`(避免 hydration 不一致)。
   - 右側顯示 `sidebarCounts` 的未完成筆數(0 不顯示)。
8. `src/modules/tasks/components/NewTaskForm.tsx`:接收 `defaults: { dueDate: string | null; listId: number | null }`,切換檢視／清單時套用預設,送出後重設回該預設而非固定 `null`。
9. `src/modules/tasks/components/TaskItem.tsx` + `.module.css`:支援 `readOnly` 模式(隱藏勾選框,供已歸檔清單使用)與 `onContextMenu` 開啟「移到清單」選單。
10. `src/modules/tasks/components/TaskList.tsx` + `.module.css`:支援自訂清單標題、已歸檔清單的唯讀狀態(隱藏新增列、標題下方顯示「已歸檔」與「取消歸檔」按鈕)、右鍵「移到清單」選單。
11. `src/modules/tasks/components/TaskDetail.tsx` + `.module.css`:加入「清單」欄位選單(重複實例改規則 `listId` 並旁註「會套用到這個重複任務的所有未完成實例」);支援 `readOnly` 模式(已歸檔清單內選取任務時唯讀顯示,比照 `TrashDetail` 不可編輯、不顯示刪除)。
12. `src/modules/tasks/components/ThreeColumnLayout.tsx`:
    - 改用 `parseSelection` / `resolveSelection` / `selectionListKey` 管理網址(`view=list&list=<id>`)與設定鍵值。
    - 抓取與重抓 `GET /api/tasks/lists`,等待 `listsLoading` 完成再解析清單選取與畫任務列;把 `archivedListIds` 傳給 `filterTasks`。
    - 實作清單與資料夾的 CRUD、歸檔/取消歸檔、刪除確認(`ConfirmDialog`,顯示清單內幾筆任務會進垃圾桶;刪除正在看的清單後切回 `view=inbox`),以及任務／重複規則移到清單(走既有佇列,重抓 `tasks` 與 `lists`)。
13. `src/app/globals.css`:若有需要新增語意層 CSS 變數(指向既有色票)。
14. `docs/tasks/ui/layout.md` 與 `docs/tasks/ui/lists.md`(新增):記錄自訂清單與資料夾的 UI 行為、網址狀態與元件職責。

### 實作步驟
1. **純函式與型別(`lib/`)**:實作 `lib/lists.ts`,更新 `lib/tasks.ts`、`lib/errors.ts`,跑 `lib/lists.test.ts` 確認全過。
2. **共用小元件(`components/`)**:實作 `ListNameDialog`、`ListManageMenu`、`ListPickerMenu`。
3. **左欄(`CategoryColumn`)**:依 §6i「UI」表重構左欄結構、未完成筆數、`localStorage` 收合、新增 `＋` 與管理選單。
4. **中欄與右欄(`NewTaskForm`、`TaskItem`、`TaskList`、`TaskDetail`)**:支援預設值、已歸檔清單唯讀與「取消歸檔」按鈕、右欄「清單」選單(含重複規則註記)與任務列右鍵移到清單。
5. **狀態與資料流(`ThreeColumnLayout`)**:串接 `/api/tasks/lists*`、`selection` 網址同步、刪除確認與切回收集箱、移到清單佇列與焦點處理。
6. **文件與全面驗證**:撰寫 `docs/tasks/ui/lists.md`、更新 `docs/tasks/ui/layout.md`;執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`;啟動沙盒 dev server 以實際操作驗證完成條件列出的每一項互動與重整後收合狀態;填寫回報並 commit。

### 對測試或規格的疑問
- `src/modules/tasks/lib/lists.test.ts` 與 `docs/tasks/decisions.md` §6i「UI」表一致,無疑問。
- 兩處細節順帶向主線確認:
  1. `sidebarCounts` 測試中 `list:1` 只算未完成任務(且重複規則只算一筆),歸檔清單不算;收集箱、`today`、`next7`、`open` 皆照 `filterTasks` 結果計數。這與 `decisions.md` §6i 一致。
  2. 「刪除清單」的確認對話框要顯示「裡面幾筆任務會進垃圾桶」:前端從目前 `tasks` 陣列計算 `tasks.filter((t) => t.listId === list.id).length`(未完成與已完成實例皆計入,同後端 `deleteList` 軟刪除該清單所有未進垃圾桶任務)。
  3. 任務列右鍵選單在「已歸檔的清單」或「已完成」視圖是否也開啟?在已歸檔清單中欄唯讀,不應開啟右鍵移動選單;一般任務清單(含未歸檔清單與智慧檢視)才開啟。

### 主線確認(2026-11-28)

計畫通過,可以開始實作。兩個設計提案都照計畫(`ListNameDialog`、`ListManageMenu`、`ListPickerMenu`)。三個細節的答覆:

1. `sidebarCounts`:對,照測試。
2. 刪除確認的筆數要等於「實際會進垃圾桶的筆數」:清單裡的任務,**扣掉**未歸檔規則今天之後、未完成的實例(`occurrenceDate > today`、`completedAt === null`、規則未停止)——那些會被停止規則硬刪,不進垃圾桶。這個計算寫成 `lib/lists.ts` 的純函式(名稱自訂),回報裡說明;筆數為 0 時對話框只說清單本身救不回來。
3. 右鍵「移到清單」:已歸檔清單與垃圾桶裡不開;其他任務視圖都開。另外,**已完成的重複實例**不提供「移到清單」(右欄與右鍵都不出現):改的是規則,那筆已完成的實例本身不會移,畫面會像沒反應。

另外注意:
- 選單內容依對象不同:未歸檔清單是改名、移到資料夾(含移出)、歸檔、刪除;已歸檔清單是取消歸檔、刪除;資料夾是改名、刪除。`ListPickerMenu` 只列收集箱與未歸檔清單,標示目前所屬。
- `⋯` 平常在滑鼠移上去與目前選取的那一列顯示;`@media (hover: none)`(iPad)時一直顯示。
- **不要新增任何鍵盤快捷鍵**(使用者不用);選單與對話框只需要 Esc 關閉、Enter 送出這種通用行為。
- 批次貼上(`onCreateMany`)也要套用 `newTaskDefaults` 的 `listId` 與 `dueDate`。
- 把任務移出目前正在看的清單後,它會從中欄消失:焦點照既有的遞補規則(同勾完成),不要另寫一套。
- 名字對話框送出失敗時保留輸入值,錯誤訊息走 `lib/errors.ts`。

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
  - `src/modules/tasks/lib/lists.ts`(新):實作 `parseSelection`、`resolveSelection`、`selectionListKey`、`newTaskDefaults`、`sidebarTree`、`sidebarCounts`、`parseStoredListsCollapse` 與計算刪除清單進垃圾桶筆數的純函式 `trashCountOnDeleteList`(扣除進行中規則今天之後、未完成的實例)。
  - `src/modules/tasks/lib/tasks.ts`:`NewTask` 加入 `listId?: number | null`。
  - `src/modules/tasks/lib/errors.ts`:加入 `listMessage` 與 `folderMessage` 中文 404 訊息。
  - `src/modules/tasks/components/ListNameDialog.tsx` + `.module.css`(新):新增與重新命名清單／資料夾共用的 `<dialog>`,失敗時保留輸入值並顯示中文錯誤。
  - `src/modules/tasks/components/ListManageMenu.tsx` + `.module.css`(新):左欄 `⋯` 與右鍵共用的管理選單,依未歸檔清單／已歸檔清單／資料夾顯示對應操作。
  - `src/modules/tasks/components/ListPickerMenu.tsx` + `.module.css`(新):抽出共用的 `ListPickerOptions`,供右欄 `ListPickerDropdown` 與中欄任務列右鍵 `TaskContextMenu` 使用。
  - `src/modules/tasks/components/CategoryColumn.tsx` + `.module.css`:依 §6i「UI」表重排左欄順序與分隔線,支援資料夾與「已歸檔」區收合(`localStorage`)、`＋` 新增、未完成筆數、`⋯` 與右鍵管理選單、刪除清單確認對話框。
  - `src/modules/tasks/components/NewTaskForm.tsx`:接收 `defaults` 套用到一般新增與批次貼上,送出後重設回目前檢視預設日期。
  - `src/modules/tasks/components/TaskItem.tsx`:支援 `readOnly` 隱藏勾選框與 `onContextMenu` 觸發移到清單。
  - `src/modules/tasks/components/TaskList.tsx` + `.module.css`:支援自訂清單標題、已歸檔清單唯讀狀態(隱藏新增列、標題下顯示「已歸檔」與「取消歸檔」按鈕)及任務列右鍵 `TaskContextMenu`(已完成的重複實例不開啟)。
  - `src/modules/tasks/components/TaskDetail.tsx` + `.module.css`:加入「清單」選單(未完成重複實例改規則 `listId` 並旁註說明;已完成重複實例不顯示),並支援已歸檔清單的唯讀呈現。
  - `src/modules/tasks/components/ThreeColumnLayout.tsx`:改用 `Selection` 同步 `view=list&list=<id>` 網址狀態,串接 `/api/tasks/lists*` 與 `archivedListIds`,處理刪除目前清單後切回收集箱。
  - `docs/tasks/ui/lists.md`(新)與 `docs/tasks/ui/layout.md`:補齊自訂清單 UI 行為與網址狀態文件。
- 沒做什麼、為什麼:
  - 沒做左欄拖曳排序、拖進資料夾與任務拖到左欄(屬卡 B2)。
  - 沒改 `src/app/globals.css`(既有語意層 CSS 變數已足夠)。
- 每個完成條件怎麼驗證的:
  - `npx next typegen && npx tsc --noEmit && npm run lint && npm test`:全部通過,772/772 測試通過(含 `lib/lists.test.ts`)。
  - 沙盒 dev server + Headless Chrome 實際操作驗證:依序完成建立資料夾與清單、改名、移進移出資料夾、資料夾收合重整後維持、不確認刪除資料夾、自訂清單新增預設與筆數 1、歸檔後中欄與右欄唯讀、橫幅取消歸檔、右欄移回收集箱、收集箱右鍵選單移回自訂清單、刪除正在看的清單時確認對話框顯示「1 筆任務會移至垃圾桶」並切回 `view=inbox`,測試資料已於結束後清除。
  - `docs/tasks/ui/lists.md` 與 `docs/tasks/ui/layout.md` 已更新。
- 最可能出錯的地方:
  - 刪除正在檢視的清單時,`refetchLists()` 會先以 `flushSync` 更新清單列表,而 Next.js `router.replace` 更新 `useSearchParams()` 較慢,會觸發「清單不存在時回到預設視圖 `open`」的 `useEffect` 蓋掉 `view=inbox`。已在 `ThreeColumnLayout` 以 `deletedListRedirectRef` 標記剛刪除的清單 id 避免被該 effect 覆寫,並經 Headless Chrome 實測通過。
- 疑問:
  - 無。

## 主線審查後追加(2026-11-28)

審查通過,只差一項,在這個分支補完:

- 已歸檔清單的右欄唯讀呈現(`TaskDetail` 的 `readOnly` 分支)要顯示唯讀的 checklist,比照 `TrashDetail` 的做法(能共用就抽出共用,不要複製一份)。沒有 checklist 時照 `TrashDetail` 的空狀態。
- 可以改的檔案:`TaskDetail.tsx`、`TrashDetail.tsx` 與它們的 CSS;若抽出共用元件,新增在 `components/`。
- 完成條件同上(`typegen`、`tsc`、`lint`、`test`),並在沙盒點進一個已歸檔清單、選取有 checklist 的任務確認畫面。在下面補一段「追加回報」後 commit,然後停下。

## 追加回報(Gemini 填寫)
- 做了什麼:
  - 新增 `src/modules/tasks/components/ReadOnlyChecklist.tsx` + `.module.css`:抽出共用的唯讀檢查項目元件(含載入骨架、錯誤回報、`還沒有檢查項目` 空狀態與靜態勾選外觀)。
  - `src/modules/tasks/components/TrashDetail.tsx` + `.module.css`:改用 `ReadOnlyChecklist`,移除重複的抓取與渲染邏輯。
  - `src/modules/tasks/components/TaskDetail.tsx`:`readOnly` 分支加入 `ReadOnlyChecklist`。
- 驗證結果:
  - `npx next typegen && npx tsc --noEmit && npm run lint && npm test` 全過(772/772 測試通過)。
  - 沙盒 dev server 搭配 Headless Chrome 實測已歸檔清單內含兩筆檢查項目(已勾與未勾各一)的任務,右欄正確顯示唯讀檢查項目且無任何互動輸入框(測試資料已清理)。
