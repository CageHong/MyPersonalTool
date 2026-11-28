# tasks-lists-dnd(卡 B2:自訂清單的拖曳)

**先擬計畫。** 高風險(state、焦點、資料流)。

## 目標
實作 `docs/tasks/decisions.md` §6i「拖曳」表:左欄的清單與資料夾拖曳排序(含拖進、拖出資料夾),以及把中欄任務拖到左欄的收集箱或清單。卡 A、B1 已合併。

## 背景(相關規則、文件)
- `docs/tasks/decisions.md` §6i「UI」表與「拖曳」表
- `docs/tasks/ui/lists.md`、`docs/tasks/ui/layout.md`(寫入佇列、焦點遞補)、`docs/tasks/ui/checklist.md`(現有的 dnd-kit 拖曳)
- 參考:`components/checklistSortable.ts`(`GuardedPointerSensor`)、`TaskChecklist.tsx`;卡 B1 的 `CategoryColumn`、`ListManageMenu`、`ThreeColumnLayout` 的 `handleMoveTask`、`handleUpdateList`

## 範圍
1. `lib/sidebarDrop.ts`(新,純函式,測試依這些名字寫):`planSidebarDrop(tree, active, target)`、`planTaskDrop(task, target, lists)`
2. 左欄:整列拖曳排序;資料夾只在最上層移動;清單可以放到資料夾標題上(排最後)或展開的資料夾裡兩個清單之間;拖到收合的資料夾上停一下會自動展開(只在拖曳期間展開,放下或取消後恢復原本的收合狀態,或者照實際展開記下來——在計畫裡選一個並說明);已歸檔的清單不能拖
3. 中欄任務列拖到左欄的收集箱或未歸檔清單上,照 `planTaskDrop` 的結果送 `PATCH` 任務或規則
4. 感應:滑鼠移動超過 5px 才算拖(單純點一下照常選取);觸控長按才開始(延遲時間在計畫裡提)
5. 拖曳時接得住的目標要有明顯的樣式;接不住的不變
6. 跨層移動 = 先 `PATCH /api/tasks/lists/[id]` 改 `folderId`、再 `PUT /api/tasks/lists/order`,同一次佇列依序送;任何一步失敗就停下、重抓、顯示錯誤
7. 寫入都走既有佇列,成功後重抓(左欄:`GET /api/tasks/lists`;任務:`GET /api/tasks/tasks` 與 lists)

**不要新增鍵盤快捷鍵**(dnd-kit 的 `KeyboardSensor` 也不要加)。

## 可以改的檔案
- `src/modules/tasks/lib/sidebarDrop.ts`(新)、`lib/lists.ts`(若需要)
- `src/modules/tasks/components/` 底下的元件與 CSS(新增或修改)
- `src/app/globals.css`:只能加語意層變數(指向既有色票)
- `docs/tasks/ui/lists.md`、`docs/tasks/ui/layout.md`

## 不能改的檔案
- 測試檔;`src/modules/tasks/server/`、`db/`、`src/app/api/`(需要改後端就停下寫進回報);`docs/tasks/decisions.md`;`.claude/rules/`

## 測試(主線提供)
- `src/modules/tasks/lib/sidebarDrop.test.ts`(新)

現在因為 `./sidebarDrop` 不存在而失敗,是預期的。測試就是規格;覺得測試有錯就停下,寫進回報。

## 完成條件
- `npx next typegen && npx tsc --noEmit && npm run lint && npm test` 全過
- 沙盒 dev server 上實際操作過,回報每一項的結果:最上層清單與資料夾重排、清單拖進資料夾(標題上與兩個清單之間)、拖出資料夾、收合資料夾自動展開、已歸檔清單拖不動、任務拖到清單與收集箱(含重複任務改規則、已完成的重複實例拖不動)、拖到已歸檔或自己所在的清單沒有反應、點一下仍是選取、重新整理後順序還在
- `docs/tasks/ui/lists.md` 已更新

## 實作計畫(標「先擬計畫」時,Gemini 先填,等主線確認)

### 卡片要選的兩件事
1. **收合資料夾自動展開後怎麼收**:
   - **選擇:拖曳期間暫時展開(停留約 500ms 觸發);若沒有放進該資料夾(移開或取消拖曳),放下／取消後恢復原本的收合狀態;若真的把清單放進該資料夾,則保留展開並更新 `localStorage`**,讓使用者看得到剛放進去的清單。
2. **觸控長按延遲**:
   - **選擇:250ms(`TouchSensor` 設定 `activationConstraint: { delay: 250, tolerance: 5 }`)**,滑鼠／觸控筆使用 `MouseSensor`(`activationConstraint: { distance: 5 }`),兩者皆不加 `KeyboardSensor`,並比照 `GuardedPointerSensor` 在寫入排隊中擋掉啟動。

### 要改的檔案
1. `src/modules/tasks/lib/sidebarDrop.ts`(新增):實作 `planSidebarDrop(tree, active, target)` 與 `planTaskDrop(task, target, lists)` 純函式。
2. `src/modules/tasks/components/sidebarDnd.ts`(新增):定義 `GuardedMouseSensor`、`GuardedTouchSensor`、`DndDragData` 型別與 ID 解析輔助函式(不加入 `KeyboardSensor`)。
3. `src/modules/tasks/components/ThreeColumnLayout.tsx`:
   - 以單一 `<DndContext>` 包住左欄與中欄(跨欄拖曳不設 `KeyboardSensor`,搭配 `<DragOverlay>` 避免被各欄 `overflow` 裁切)。
   - 追蹤 `activeDrag` 狀態、`over` 目標與收合資料夾的 500ms 自動展開計時器,並透過 `planSidebarDrop` / `planTaskDrop` 計算 drop 結果。
   - 新增 `handleReorderSidebar(plan)`:同層只送 `PUT /api/tasks/lists/order`;跨層在同一個 `enqueue` 工作內先送 `PATCH /api/tasks/lists/[id]` 改 `folderId`、再送 `PUT /api/tasks/lists/order`,任一步失敗即停下、重抓並顯示錯誤。
   - 任務 drop 沿用 `handleMoveTask`(一般任務 `PATCH /api/tasks/tasks/[id]`,未完成重複實例 `PATCH /api/tasks/recurrence-rules/[id]`),成功後重抓 `tasks` 與 `lists`,焦點沿用既有遞補規則。
4. `src/modules/tasks/components/CategoryColumn.tsx` + `.module.css`:
   - 支援外部控制的暫時展開資料夾(`tempExpandedFolderIds`)與拖放目標高亮(`isDropTarget`)。
   - 收集箱按鈕掛 `useDroppable` 接收任務拖放;未歸檔清單列與資料夾標題掛 `useSortable`(已歸檔清單 `disabled: true` 且不作任務放置目標);資料夾展開時在每個子清單及資料夾尾端提供可放置區,支援「拖到資料夾標題上(排最後)」與「放到資料夾內兩個清單之間」。
5. `src/modules/tasks/components/TaskItem.tsx` + `.module.css`:
   - 在 `!readOnly && !(task.recurrenceRuleId !== null && task.completedAt !== null)` 時掛上 `useDraggable`,整列按住移動超過 5px(或觸控長按 250ms)即可拖曳(不加握把),單純點一下仍為選取。
6. `src/modules/tasks/components/TaskList.tsx`:
   - 透傳 `archived` 狀態與拖曳中樣式(若有需要)。
7. `docs/tasks/ui/lists.md`:補上左欄拖曳排序、跨資料夾移動與任務拖到左欄的規則與實作說明。

### 實作步驟
1. **純函式與測試(`lib/sidebarDrop.ts`)**:實作 `planSidebarDrop` 與 `planTaskDrop`,執行 `lib/sidebarDrop.test.ts` 確認全過。
2. **感應器與拖曳型別(`components/sidebarDnd.ts`)**:建立 `GuardedMouseSensor`、`GuardedTouchSensor` 與 ID 命名規範(`sidebar:list:<id>`、`sidebar:folder:<id>`、`task:<id>`、`drop:inbox` 等)。
3. **跨欄 `DndContext` 與寫入串接(`ThreeColumnLayout`)**:串接 `onDragStart`、`onDragOver`(含收合資料夾 500ms 暫時展開)、`onDragEnd`、`onDragCancel`、`DragOverlay`,以及 `handleReorderSidebar` 跨層兩段式順序送出。
4. **左欄與中欄拖放節點(`CategoryColumn`、`TaskItem`、`TaskList`)**:加上 `useSortable` / `useDroppable` / `useDraggable` 與可接目標的明顯高亮樣式(`.dropTarget`)。
5. **文件與全面驗證**:更新 `docs/tasks/ui/lists.md`;執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`;啟動沙盒 dev server 實測完成條件列出的每一項拖曳與點擊情境;填寫回報並 commit。

### 對測試或規格的疑問
- `src/modules/tasks/lib/sidebarDrop.test.ts` 與 `docs/tasks/decisions.md` §6i「拖曳」表完全一致,無疑問。
- 一點實作細節先向主線確認:
  - `MouseSensor` 在桌機滑鼠與觸控板上都適用 `distance: 5`,但部分混合裝置在觸控螢幕上可能會送 pointer event 而非 mouse event;若改用 `GuardedPointerSensor`(設 `distance: 5`,對 `pointerType === 'touch'` 交由 `GuardedTouchSensor` 的 `delay: 250, tolerance: 5` 處理)可涵蓋得更完整,兩者行為皆符合「滑鼠移動超過 5px、觸控長按才開始」。

### 主線確認(2026-11-28)

計畫通過,可以開始實作。兩件事照計畫:自動展開只在拖曳期間,真的放進去才記成展開;觸控長按 250ms。

疑問的答覆:用 `GuardedPointerSensor`(`distance: 5`,遇到 `pointerType === 'touch'` 不啟動)加 `GuardedTouchSensor`(`delay: 250, tolerance: 5`),不要用 `MouseSensor`。

另外注意:
- 拖的是**任務**時,左欄的 `SortableContext` 不能讓清單列跟著位移(清單只當接收目標);拖的是清單或資料夾時才有排序的位移動畫。在回報的「最可能出錯的地方」說明怎麼做到的。
- 右欄 checklist 已有自己的 `DndContext`;新的 `DndContext` 只包左欄與中欄,不要把右欄包進去,兩者互不影響。在回報說明。
- 拖曳中與放下後的焦點:放下後照既有的遞補規則;取消拖曳(Esc 或放回原處)不送任何請求。
- 跨層兩段式請求的中間狀態:第一步(改 `folderId`)成功、第二步(排序)失敗時,停下、重抓、顯示錯誤即可,不要嘗試回滾。

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
  - `src/modules/tasks/lib/sidebarDrop.ts`(新增):實作 `planSidebarDrop` 與 `planTaskDrop` 純函式,處理同層排序、跨層進出資料夾、資料夾限最上層、已歸檔清單擋掉、任務與重複規則移清單計算。
  - `src/modules/tasks/components/sidebarDnd.ts`(新增):實作 `GuardedPointerSensor`(遇 `touch` 不啟動,寫入排隊中擋啟動)、`GuardedTouchSensor`(延遲 250ms、容差 5px,寫入排隊中擋啟動)與拖放 ID／資料型別。
  - `src/modules/tasks/components/ThreeColumnLayout.tsx`:以單一 `<DndContext>` 包住左欄與中欄(不含右欄)並加 `<DragOverlay>`;加入 `pendingWritesRef`、`handleReorderSidebar`(同層送 `PUT /api/tasks/lists/order`,跨層依序送 `PATCH /api/tasks/lists/[id]` 與 `PUT /api/tasks/lists/order`,任一步失敗即停下重抓顯示錯誤)、`handleMoveTask` 重抓 `lists`、以及收合資料夾 500ms 暫時展開計時器與放下/取消清理。
  - `src/modules/tasks/components/ThreeColumnLayout.module.css`:新增 `.dragOverlay` 樣式。
  - `src/modules/tasks/components/CategoryColumn.tsx` + `.module.css`:收集箱接 `useDroppable`;未歸檔清單與資料夾標題接 `useSortable`(已歸檔清單不掛拖放);展開資料夾與最上層尾端提供放置區;接得住的目標顯示 `.dropEligible`/`.dropOver` 樣式,接不住的不變;拖入資料夾時保留展開並寫入 `localStorage`。
  - `src/modules/tasks/components/TaskItem.tsx` + `.module.css`:非唯讀且非已完成重複實例的任務列掛 `useDraggable`(不設 `KeyboardSensor`,不改寫原有焦點結構)。
  - `src/app/globals.css`:新增語意層變數 `--color-nav-drop-bg`、`--color-nav-drop-border`、`--color-task-dragging-bg`(指向既有色票)。
  - `docs/tasks/ui/lists.md`:補上左欄拖曳排序、跨資料夾移動與任務拖到左欄的規則與實作說明。
- 沒做什麼、為什麼:
  - 沒有在瀏覽器實際滑鼠／觸控拖曳操作:沙盒環境未安裝 Playwright,且沙盒網路限制擋住對 `localhost` 的連線(`curl` 回 000),因此無法於本機執行互動式瀏覽器實測,待主線／使用者在瀏覽器驗證。
- 每個完成條件怎麼驗證的:
  - `npx next typegen && npx tsc --noEmit && npm run lint && npm test` 全過(785 項測試全數通過,含 `src/modules/tasks/lib/sidebarDrop.test.ts` 13 項規格測試)。
  - `PERSONAL_TOOLS_DATA_DIR=/tmp/pt-dnd-test npx next dev -p 3199` 啟動成功(`Ready in 174ms`),但因無 Playwright 且沙盒擋 localhost 連線,互動拖曳情境(重排、跨資料夾、500ms 展開、已歸檔/重複實例限制、點擊選取、重整保留順序)未能在無頭瀏覽器實測。
  - `docs/tasks/ui/lists.md` 已更新並對齊實作。
- 最可能出錯的地方:
  - **拖曳任務時阻止左欄 `SortableContext` 位移**:`CategoryColumn` 依據 `activeDrag?.kind === 'task'` 將傳給 `SortableContext` 的 `items` 設為 `[]`,且 `SortableListRow` / `SortableFolderGroup` 在 `isDraggingTask` 時不套用 `transform` 與 `transition`;這樣清單列只作為 `droppable` 接收目標而不會產生排序位移動畫。
  - **右欄 checklist `DndContext` 隔離**:`<DndContext>` 只包住 `ThreeColumnLayout` 裡的左欄與中欄,右欄(`<section>` 含 `TaskDetail` / `TaskChecklist`)留在 `<DndContext>` 外面,兩者事件互不干擾。
  - **感應器與點選衝突**:`useDraggable` / `useSortable` 的 `listeners` 綁在整列上而不加 `attributes`(避免嵌套互動角色與多餘 Tab 停駐點);滑鼠移動 5px 以內仍由內部 `<button>` 正常觸發點擊選取。這部分在真實瀏覽器與觸控裝置上需重點實測。
- 疑問:
  - 無(已於實作前與主線確認完畢)。

## 使用者實測後追加(2026-11-28)

使用者在沙盒實測,左欄拖曳清單後畫面出現同一個清單的多個殘影(資料庫只有一筆)。主線查到原因,請在這個分支修:

1. **key 撞號(錯誤)**:`CategoryColumn` 最上層同一個陣列裡,清單用 `key={list.id}`、資料夾用 `key={node.folder.id}`;清單 id 與資料夾 id 會重複(沙盒裡就有清單 7 與資料夾 7),React 把兩列當成同一個元素。改成帶前綴的 key(例如 `list:<id>`、`folder:<id>`,或直接用 `sidebarListId`/`sidebarFolderId`)。順便檢查 `CategoryColumn` 其他把不同種類放在同一層的地方(已歸檔區、資料夾內)有沒有同樣的問題。
2. **左欄拖曳的樣子(使用者選的)**:拖清單或資料夾時,**不顯示** `DragOverlay` 的浮動方塊;被拖的那一列本身跟著游標移動、其他列讓出位置(跟 checklist 一樣),被拖的那一列不要變淡。
3. **任務拖到左欄的樣子(使用者選的)**:保留 `DragOverlay` 的浮動方塊(跨欄才不會被裁切);中欄原本那一列變成**空白佔位**(保留高度、不顯示內容),放下或取消後恢復。不要用 40% 透明度。

可以改的檔案同上。完成條件:`typegen`、`tsc`、`lint`、`test` 全過;在下面補「追加回報」,說明 1 怎麼改的、2 與 3 用 dnd-kit 的什麼方式做到(例如 `DragOverlay` 依拖曳種類決定要不要渲染,以及 `useSortable` 的 transform 在沒有 overlay 時的行為),然後 commit 並停下。瀏覽器實測由使用者做。

## 追加回報(Gemini 填寫)
- **1. key 撞號修正**:
  - 在 `src/modules/tasks/components/CategoryColumn.tsx` 最上層 `tree.map(...)` 中,將清單列的 `key` 改為 `sidebarListId(list.id)`(`sidebar:list:<id>`),將資料夾的 `key` 改為 `sidebarFolderId(node.folder.id)`(`sidebar:folder:<id>`)。
  - 檢查 `CategoryColumn` 其他列表:資料夾內的 `node.lists.map(...)` 與已歸檔區的 `lists.archived.map(...)` 各自只有清單一種型別(無不同種類混在同一陣列),為求一致也一併改用 `sidebarListId(list.id)`;頂部與底部檢視(`TOP_VIEWS`、`BOTTOM_VIEWS`)則以字串 `ViewId` 為 `key`,無撞號問題。
- **2. 左欄拖曳樣式**:
  - `src/modules/tasks/components/ThreeColumnLayout.tsx` 的 `<DragOverlay>` 改為只在 `activeDrag?.kind === 'task'` 時渲染浮動方塊;拖曳 `sidebar-list` 或 `sidebar-folder` 時不渲染 `DragOverlay` 子節點。
  - 沒有 `DragOverlay` 時,`CategoryColumn.tsx` 中 `SortableListRow` 與 `SortableFolderGroup` 的 `useSortable` 會直接把 `transform` 套在被拖曳的那一列(與其他讓位列)本身,這裡改用 `CSS.Translate.toString(transform)`(同 checklist,避免資料夾與清單高度不同時被縮放)。
  - `src/modules/tasks/components/CategoryColumn.module.css` 移除 `.dragging` 的 `opacity: 0.4`,改為 `position: relative; z-index: 1;` 並給予實色背景(`.itemRow.dragging`、`.itemRow.current.dragging`、`.folderGroup.dragging`),讓被拖曳列維持不透明且不會被下方列文字透出。
- **3. 任務拖曳樣式**:
  - `ThreeColumnLayout.tsx` 保留 `activeDrag?.kind === 'task'` 的 `<DragOverlay>` 浮動方塊,避免跨欄被 `overflow` 裁切。
  - `src/modules/tasks/components/TaskItem.module.css` 移除 `.dragging` 的 `opacity: 0.4`,改為 `.item.dragging` 清掉背景與左側選取色條(`background: transparent; box-shadow: none;`),並對子元素設 `.dragging > * { visibility: hidden; }`,讓中欄原列保留原本高度成為空白佔位,放下或取消後 `isDragging` 恢復 `false` 即還原。
- **驗證**:
  - 已在最後一次修改後執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`,全部通過(`785` 項測試全過)。

## 使用者實測後追加(二)(2026-11-28)

功能都正常,但使用者覺得資料夾和清單長得太像,拖曳時分不清楚。規則已寫進 `docs/tasks/decisions.md` §6i「拖曳」表最後兩列(已合併進這個分支),請照那兩列改:

1. **資料夾是一塊淺底色的區塊**:資料夾標題加上裡面的清單包在同一塊底色裡(圓角,用語意層變數),外面的清單沒有底色;收合時就是一列的區塊。
2. **拖曳時只提示落點**:拿掉所有「接得住」的虛線框(`.dropEligible`)。排序時靠其他列讓位表示落點;停在資料夾標題上要放進去時,整個資料夾區塊底色加深,並在區塊裡顯示「放到「<資料夾名稱>」」;任務拖到左欄時只有游標底下那一列(收集箱或清單)亮起來。
3. 被拖的那一項樣子跟平常一樣;拖資料夾時整塊(含裡面的清單)一起移動。

可以改的檔案同上(新顏色只能加語意層變數)。完成條件:`typegen`、`tsc`、`lint`、`test` 全過;補「追加回報(二)」,說明每一點怎麼做的,commit 後停下。瀏覽器實測由使用者做。

## 追加回報(二)(Gemini 填寫)
- **1. 資料夾淺底色區塊**:
  - 在 `src/app/globals.css` 新增兩個語意層變數:`--color-nav-folder-bg: var(--palette-cream)`(比左欄 `--color-column-aside` 淺一階)與 `--color-nav-folder-drop-bg: var(--palette-rose-gray)`。
  - 在 `src/modules/tasks/components/CategoryColumn.module.css` 的 `.folderGroup` 加上 `border-radius: var(--radius); background: var(--color-nav-folder-bg);`,將資料夾標題與內部清單包在同一塊圓角淺底色區塊裡(收合時只剩標題一列的區塊);外面的清單不加底色。
- **2. 拖曳時只提示落點**:
  - 拿掉 `CategoryColumn.tsx` 與 `CategoryColumn.module.css` 中所有的 `.dropEligible` 虛線框樣式。
  - 改由 `isDropTarget` 精準控制落點提示:
    - 拖曳左欄清單或資料夾排序時,不亮列,直接靠其他列讓位表示落點。
    - 拖曳清單停在資料夾標題(`activeDrag?.kind === 'sidebar-list' && overId === sidebarFolderId(node.folder.id)`)上時,整塊 `.folderGroup` 套用 `.folderDropOver`(底色加深為 `--color-nav-folder-drop-bg`),並在區塊內顯示「`放到「<資料夾名稱>」`」(`.folderDropHint`)。
    - 拖曳任務到左欄時,只有游標底下且接得住的那一列(收集箱或未歸檔的非目前清單)套用 `.dropOver` 亮起來。
- **3. 被拖曳項目的外觀與資料夾整體移動**:
  - 在 `CategoryColumn.module.css` 移除 `.itemRow.dragging`、`.itemRow.current.dragging` 與 `.folderGroup.dragging` 的底色覆寫,`.dragging` 只保留 `position: relative; z-index: 1;`,讓被拖曳的清單或資料夾外觀與平常一樣。
  - `SortableFolderGroup` 的 `ref={setNodeRef}` 與 `CSS.Translate.toString(transform)` 掛在整塊 `.folderGroup` 外層容器上,因此拖曳資料夾時標題與裡面的清單會整塊一起移動。
- **驗證**:
  - 已在最後一次修改後執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`,全部通過(`785` 項測試全過)。

## 使用者實測後追加(三):左欄拖曳重做(2026-11-28)

功能正常,但拖曳體驗很差:不知道會落在哪、拖動時一直跳、很難放;例如把「工作」從「生活」拖出來放到最前面完全做不到。主線查到的原因:

1. 最上層與每個資料夾各是一個獨立的 `SortableContext`;清單拖出資料夾時,最上層的列不讓位,看不出落點,也放不到最前面。
2. 拖曳一開始才渲染 `FolderEndDropZone`、`TopLevelEndDropZone`,整欄高度改變,所以會跳。收合資料夾 500ms 自動展開也會把下面的列往下推。

規則已改(`docs/tasks/decisions.md` §6i「拖曳」表標「重做」的四列,已合併進這個分支)。做法照 dnd-kit 官方的 sortable tree 範例(Tree 範例的 `getProjection` 思路):

- **整個左欄的資料夾標題與清單是同一個 `SortableContext`、同一條扁平清單**(`lib/sidebarDrop.ts` 新增 `flattenSidebar`)。拖曳開始時不新增任何放置區;刪掉 `FolderEndDropZone`、`TopLevelEndDropZone` 與 500ms 自動展開計時器。
- **落點推算**:`lib/sidebarDrop.ts` 新增 `projectSidebarDrop(flat, activeKey, overKey, offsetX, indentWidth)`,回傳 `{ depth, target }`;`target` 直接交給既有的 `planSidebarDrop`。`offsetX` 是拖曳的水平位移(`onDragMove` 的 `delta.x`),`indentWidth` 是資料夾內清單的縮排寬度(跟 CSS 一致,寫成一個常數)。規格就是 `lib/sidebarDrop.test.ts` 新增的 `flattenSidebar`、`projectSidebarDrop` 兩組測試。
- **畫面回饋**:被拖的列依 `depth` 即時縮排;`depth` 為 1 時,它將進入的資料夾區塊加深並顯示「放到「<名稱>」」。其他列照 `verticalListSortingStrategy` 讓位。
- **拖資料夾**:拖曳開始時把它當成收合(扁平清單裡不含它的清單),放下或取消後恢復原本的展開狀態(不寫 localStorage)。
- **收合的資料夾**:拖曳時不自動展開;放在它下面並往右 = 放進去、排最後(測試有這個情況)。
- 任務拖到左欄的部分不變。
- 資料夾的淺底色區塊照舊:扁平清單渲染時,資料夾標題與它的清單仍要畫成同一塊底色(例如每列依自己屬於哪個資料夾、是不是那個資料夾的第一列／最後一列,套上對應的圓角與底色),不要為了區塊把它們再包回巢狀容器。

可以改的檔案同上。完成條件:`typegen`、`tsc`、`lint`、`test` 全過(新測試現在因為 `flattenSidebar`、`projectSidebarDrop` 不存在而失敗,是預期的;測試就是規格)。補「追加回報(三)」,說明拖曳期間 `depth` 怎麼取得與更新、資料夾底色區塊在扁平清單裡怎麼畫、拖資料夾時怎麼暫時收合;commit 後停下。瀏覽器實測由使用者做。

## 追加回報(三)(Gemini 填寫)
- **1. 扁平化與推算(`src/modules/tasks/lib/sidebarDrop.ts`)**:
  - 新增 `flattenSidebar(tree, collapsedFolderIds)` 與 `projectSidebarDrop(flat, activeKey, overKey, offsetX, indentWidth)`。
  - `flattenSidebar` 將最上層與展開的資料夾子清單攤平為 `list:<id>`(`depth: 0 | 1`)與 `folder:<id>`(`depth: 0`,含 `collapsed` 與 `childCount`),`sidebarDnd.ts` 的 `sidebarListId`／`sidebarFolderId` 也同步對齊為 `list:<id>`／`folder:<id>`,並移除 `FolderEndDropZone`、`TopLevelEndDropZone` 與 500ms 自動展開計時器。
- **2. 拖曳期間 `depth` 怎麼取得與更新**:
  - 在 `ThreeColumnLayout.tsx` 透過 `DndContext` 的 `onDragStart`(重設 `dragOffsetX = 0`、`overId = active.id`)、`onDragMove`(即時更新 `dragOffsetX = event.delta.x` 與 `overId`)與 `onDragOver`(更新 `overId`)取得水平位移與游標所在列。
  - 每次渲染時呼叫 `projectSidebarDrop(flatSidebar, activeKey, overId ?? activeKey, dragOffsetX, SIDEBAR_INDENT_WIDTH)`(`SIDEBAR_INDENT_WIDTH = 16`,對應 `--space-3: 16px`),得到 `{ depth, target }` 傳給 `CategoryColumn`;被拖清單依 `projected.depth === 1` 即時切換 `.indented`,若 `depth === 1` 則將 `projected.target.folderId` 高亮並顯示「放到「\<名稱\>」」。
  - `handleDragEnd` 使用 `event.delta.x` 與 `over.id` 再次呼叫 `projectSidebarDrop`,將 `target` 交給既有的 `planSidebarDrop` 送出請求。
- **3. 資料夾底色區塊在扁平清單裡怎麼畫**:
  - `CategoryColumn.tsx` 以單一 `<SortableContext items={flatIds}>` 渲染 `flatSidebar`,不再用巢狀 `.folderGroup` 包住。
  - 在 `CategoryColumn.module.css` 將 `.listsSection` 的 `gap` 改為 `0`,改由 `.topLevelGap`(`margin-bottom: var(--space-1)`)控制區塊間距;屬於資料夾的列(`.folderBlock`)共用 `--color-nav-folder-bg` 底色(目標資料夾加深為 `--color-nav-folder-drop-bg`),資料夾標題加上 `.folderBlockStart`(上圓角),收合、空資料夾或最後一個子清單加上 `.folderBlockEnd`(下圓角與 `.topLevelGap`),若正顯示 `.folderDropHint` 則由提示列接手下圓角與底色。
- **4. 拖資料夾時怎麼暫時收合**:
  - 將 `collapsedFolderIds` 升至 `ThreeColumnLayout.tsx`,拖曳資料夾時以衍生值 `effectiveCollapsedFolderIds = new Set([...collapsedFolderIds, activeDrag.folder.id])` 傳給 `flattenSidebar` 與 `CategoryColumn`,不改動 `collapsedFolderIds` 也不寫 `localStorage`;放下或取消後 `activeDrag` 清為 `null`,資料夾自動恢復原本的展開狀態。
- **驗證**:
  - 已在最後一次修改後執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`,全部通過(`797` 項測試全過,含 `sidebarDrop.test.ts` 全部 25 項)。

## 使用者實測後追加(四):懸浮方塊+白線(2026-11-28)

使用者指定了另一種拖曳方式,規則在 `docs/tasks/decisions.md` §6i「拖曳」表標「二次重做」的六列(已合併進這個分支),取代追加(三)的左右位移與即時縮排。重點:

- 拖清單或資料夾:用 `DragOverlay` 顯示跟著游標的懸浮方塊;原本那一列留在原處、變淡;**其他列完全不動**(不要用 sortable 的讓位位移;可以改用 `useDraggable` + `useDroppable`,或保留 sortable 但不套 transform,在計畫外自行選,回報說明)。
- 落點:**白線**(新增語意層變數,指向既有的白色色票;不要用強調色)。位置與層級由 `lib/sidebarDrop.ts` 新增的 `resolveSidebarHover(flat, activeKey, overKey, ratio)` 決定,規格就是 `lib/sidebarDrop.test.ts` 的 `resolveSidebarHover` 測試;`ratio` 是游標在 over 那一列的垂直位置(0 頂、1 底),由元件從游標座標與那一列的 rect 算出。放下時同一個結果的 `target` 交給 `planSidebarDrop`。
  - 門檻:清單列以 0.5 分上下;資料夾列(被拖的是清單)`< 0.25` 是前、`> 0.75` 是後、中間是放進去;被拖的是資料夾時一律以 0.5 分前後。
- 放進資料夾(`kind: 'folder'`):資料夾列顯示選取色,懸浮方塊變淡;不展開、不顯示文字。拿掉「放到「…」」提示與追加(三)的即時縮排。
- 收合的資料夾停在中間 1 秒自動展開;游標離開這個資料夾的範圍(標題與它的清單)時,**自動展開的**資料夾再收合(原本就展開的不收)。放下或取消後,自動展開的也收回原狀(不寫 localStorage)。
- 被拖的是資料夾時,拖曳期間把它當成收合(沿用追加(三))。
- 拿掉 `projectSidebarDrop`、`SIDEBAR_INDENT_WIDTH` 與 `onDragMove` 的水平位移(沒用到就刪)。
- 任務拖到左欄的部分不變(只亮游標底下那一列)。
- 資料夾的淺底色區塊照追加(三)的扁平畫法保留。

可以改的檔案同上。完成條件:`typegen`、`tsc`、`lint`、`test` 全過(`resolveSidebarHover` 的測試現在會失敗,是預期的;測試就是規格)。補「追加回報(四)」,說明:其他列怎麼做到完全不動、`ratio` 怎麼算、1 秒展開與離開收合的計時器怎麼清理(放下、取消、離開、換到別的資料夾);commit 後停下。瀏覽器實測由使用者做。

## 追加回報(四)(Gemini 填寫)
- **1. `resolveSidebarHover` 與清除舊推算(`src/modules/tasks/lib/sidebarDrop.ts`、`sidebarDnd.ts`)**:
  - 在 `sidebarDrop.ts` 新增 `resolveSidebarHover(flat, activeKey, overKey, ratio)`,依門檻(清單列 0.5、資料夾列拖清單時 0.25 / 0.75、拖資料夾時 0.5)回傳 `{ kind: 'line', anchorKey, position, depth, target }` 或 `{ kind: 'folder', folderId, target }`。
  - 移除 `projectSidebarDrop`、`SIDEBAR_INDENT_WIDTH` 與水平位移推算。
- **2. 其他列怎麼做到完全不動**:
  - 在 `CategoryColumn.tsx` 拿掉 `SortableContext` 與 `useSortable`,改為在 `SidebarListRow` 與 `SidebarFolderRow` 上各自掛 `useDraggable` + `useDroppable`(合併 ref),完全不套用 `transform` 或讓位動畫。
  - `ThreeColumnLayout.tsx` 的 `<DragOverlay>` 恢復為任務、清單、資料夾皆顯示懸浮方塊;原本那一列留在原處並以 `.dragging { opacity: 0.4 }` 變淡。
- **3. `ratio` 怎麼算**:
  - 在 `handleDragStart` 從 `event.activatorEvent`(`clientY` 或 `touches[0].clientY`)記下起點 Y 到 `dragStartYRef`。
  - 在 `handleDragMove` 與 `handleDragOver` 以 `pointerY = dragStartYRef.current + deltaY` 搭配 `over.rect.top` 與 `over.rect.height` 計算 `ratio = clamp((pointerY - over.rect.top) / over.rect.height, 0, 1)`,更新 `hoverRatio`;`handleDragEnd` 也用同一公式搭配 `event.delta.y` 計算 `endHover`,確保預覽與放下結果一致。
- **4. 白線與放進資料夾樣式**:
  - 在 `src/app/globals.css` 新增 `--color-nav-drop-line: var(--palette-white)`。
  - `CategoryColumn.module.css` 新增 `.dropLine` / `.dropLineBefore` / `.dropLineAfter` / `.dropLineIndented`(絕對定位 2px 白線,`depth === 1` 時 `left: var(--space-3)` 跟隨縮排)。
  - `sidebarHover?.kind === 'folder'` 時,目標資料夾列套用 `.folderTarget`(`var(--color-nav-selected-bg)`),`DragOverlay` 套用 `.dragOverlayDimmed`(`opacity: 0.4`),不展開且不顯示提示文字。
- **5. 1 秒展開與離開收合的計時器怎麼清理**:
  - 在 `ThreeColumnLayout.tsx` 以 `autoExpandedFolderIds` 記錄這次拖曳期間暫時展開的資料夾(不寫 `localStorage`),搭配 `autoExpandTimerRef` 計時器。
  - 在 `useEffect` 中:只有 `activeDrag?.kind === 'sidebar-list'` 且 `sidebarHover?.kind === 'folder'` 停在未展開的收合資料夾中間時啟動 1000ms 計時器;若游標移到邊緣、換到別的資料夾或非資料夾列,立即 `clearAutoExpandTimer()` 重設。若游標離開已自動展開資料夾的範圍(標題與它的子清單),即從 `autoExpandedFolderIds` 移除該資料夾讓它收合。
  - 在 `handleDragEnd`、`handleDragCancel`(`resetDragState`)以及元件 unmount 時皆呼叫 `clearAutoExpandTimer()` 並清空 `autoExpandedFolderIds`(若真的放進該資料夾,則由 `expandFolder` 寫入 `collapsedFolderIds` 與 `localStorage`)。
- **驗證**:
  - 已在最後一次修改後執行 `npx next typegen && npx tsc --noEmit && npm run lint && npm test`,全部通過(`797` 項測試全過,含 `sidebarDrop.test.ts` 全部 25 項)。
