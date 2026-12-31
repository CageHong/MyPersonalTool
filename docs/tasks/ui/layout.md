# UI:三欄版面與共用行為

三欄結構、網址狀態、欄位儲存時機、寫入佇列與焦點遞補、中欄過場。**動到 state、effect、焦點或資料流前讀這一份。**

功能各自的行為另見 `docs/tasks/ui/checklist.md`、`docs/tasks/ui/recurrence.md`、`docs/tasks/ui/habits.md`、`docs/tasks/ui/reminders.md`。決策理由見 `docs/tasks/decisions.md` §4、§5。

## 三欄

| 欄 | 職責 |
|---|---|
| 分類欄 | 智慧檢視清單;決定第二欄顯示哪些任務 |
| 任務清單 | 頂端是新增列,下方是任務列;點任務列選取它 |
| 編輯欄 | 顯示被選取的任務,各欄位可編輯 |

本輪的智慧檢視包含收集箱(`view=inbox`)、今天、未來 7 天、全部未完成、已完成,並支援自訂清單(`view=list&list=<id>`)與清單資料夾(見 `docs/tasks/ui/lists.md`)、標籤(`view=tag&tag=<id>`,見 `docs/tasks/ui/tags.md`)。另外有「習慣」(`view=habits`,中欄換成習慣清單、右欄換成習慣的編輯面板,見 `docs/tasks/ui/habits.md`)、「排程」(`view=schedule&week=YYYY-MM-DD`,見 `docs/tasks/ui/schedule.md`)、「目標」(`view=goals`,見 `docs/tasks/ui/goals.md`)與左欄底部的「提醒」(`view=reminders`,中欄與右欄整組換成提醒管理面板,見 `docs/tasks/ui/reminders.md`)、「垃圾桶」(`view=trash`,排在左欄最底端)。

**垃圾桶視圖(`view=trash`)**：中欄(`TrashList`)抓取 `GET /api/tasks/trash`,依刪除時間由新到舊列出,沒有新增列、沒有分組排序設定、沒有勾選框;標題列右側在非空時顯示「清空垃圾桶」(經 `ConfirmDialog` 確認)。右欄(`TrashDetail`)唯讀顯示欄位與 checklist(不顯示提醒編輯器),底部提供「還原」與「永久刪除」(經 `ConfirmDialog` 確認)。一般任務右欄(`TaskDetail`)的「刪除」改為軟刪除移進垃圾桶,不跳確認也不顯示復原提示。垃圾桶的寫入(還原、永久刪除、清空)走同一條佇列,成功後重抓 `GET /api/tasks/tasks` 與 `GET /api/tasks/trash` 並沿用焦點遞補規則。

**中欄頂端是標題列:清單名稱加分組與排序的選單**(`ViewSettingsMenu`)。選單有三組單選:分組(不分組 / 日期 / 優先級)、排序(建立時間 / 截止日 / 優先級 / 標題)、順序(兩個方向,說法跟著排序欄位走)。點選即存、選完不關;換排序欄位時方向回到該欄位的起始方向。每個清單各存一份,存在伺服器(`task_list_view`),寫入後重抓 `GET /api/tasks/list-views`,不做樂觀更新。

**中欄的任務分區塊畫。** `ThreeColumnLayout` 把篩選後的任務交給 `arrangeTasks` 排成區塊(置頂 → 各分組),`TaskList` 每個區塊畫一個標題(名稱加筆數)與一個 `<ul>`;不分組也沒有置頂時只有一區、沒有標題。區塊攤平的順序就是 DOM 裡任務列的順序,寫入後的焦點遞補照舊依這個順序找下一列。清單與設定都載入完才第一次畫出任務列。

**置頂在右欄切換**(優先級下方的按鈕,`aria-pressed`),點選即存。任務只是換區塊、仍在視圖裡,右欄不重新掛載,焦點留在按鈕上。已完成的任務可以是置頂狀態,但不進置頂區塊。

**選取狀態放在網址。** `?view=today&task=123` 或 `?view=list&list=12&task=123`。`view` 與 `list` 決定分類欄選的檢視或自訂清單,`task` 是被選取的任務 id;沒有 `task` 時編輯欄顯示空狀態。`useSearchParams` 在 `ThreeColumnLayout` 讀一次往下傳,用 `router.replace` 寫。不要用元件內的 state 存這三個值。

**「今天」在 `ThreeColumnLayout` 取一次往下傳。** `ThreeColumnLayout` 以 `useToday()` 取得今天的 `YYYY-MM-DD`(跨過本地午夜與分頁回到前景時重算),往下傳給 `CategoryColumn`、`DueDateDialog`、`MonthCalendar`,並在篩選、分組與習慣步進計數時共用同一個 `today`。

## 欄寬、收合與抽屜

- **最小寬度與拖拉**：常數集中在 `src/modules/tasks/lib/layout.ts`（左 180px、中 360px、右 320px）。左右分隔線上的 `ResizeHandle` 以 Pointer Events 支援滑鼠拖拉（不進 Tab 順序、不佔版面寬度）；拖拉過程中只寫 `--left-width-drag` / `--right-width-drag`（`--left-width` / `--right-width` 歸 React 的 style prop 管），放開時移除，並以 `applyDragWidth` 寫入 state 與 `localStorage`（key `'tasks:layout'`）：拖的那一側存拖到的寬度，另一側存它畫面上的寬度，放開後才不會被等比例縮放拉回去。
- **手動收合切換鈕**：固定放在中欄標題列最左端與最右端，收合與展開共用同一顆鈕，依實際畫面狀態顯示 `aria-expanded` 與 `aria-label`。
- **抽屜**：右欄 `<section>` 在結構上只畫一份，固定於 `.layout`（`position: relative`），不放在中欄捲動容器內。右欄收合且網址有 `task`（或習慣視圖有 `habit`）時改套抽屜樣式覆蓋在右側（中欄不變暗、點中欄不關）；按「關閉」從網址移除選取並將焦點移回中欄對應列；抽屜開著時按右欄展開鈕直接切回一般欄，不重新掛載 `TaskDetail` / `HabitDetail`、保留編輯中草稿。
- **自動收合**：視窗變窄時先縮中欄至 360px，再依左右欄超出各自最小寬度的比例縮減側欄，三欄都到底時先自動收右欄（改為抽屜）、再自動收左欄。自動收合期間對應的切換鈕設 `aria-disabled="true"` 與 `title="視窗太窄"`，且不覆寫 `localStorage`，視窗放寬後恢復使用者原本的設定。
- **Hydration 安全**：第一次 render 一律使用預設展開寬度，掛載後才在 `useEffect` 讀取 `localStorage` 並以 `ResizeObserver` 量測容器寬度。

## 欄位儲存

**每個欄位各自儲存,各自送一次 PATCH。**

| 欄位 | 儲存時機 |
|---|---|
| 標題 | 失焦即存 |
| 描述 | 失焦即存 |
| 優先級 | 點選即存 |
| 截止日 | 選好按確定才存;與重複設定一起,在同一個日期選單裡按確定才存 |
| 置頂 | 點選即存 |
| checklist 項目 | 勾選即存;文字失焦或 Enter 存;新增列按 Enter 送出;刪除不跳確認 |

**編輯中的輸入框不被重抓覆蓋。** 標題與描述在聚焦期間,值由該輸入框自己的 local state 持有;失焦後才跟隨伺服器資料。這是「畫面更新一律重新抓」的唯一例外,理由是慢網路下重抓回來的舊值會蓋掉使用者正在打的字。

**欄位被伺服器拒絕時保留輸入值。** 送出的值被擋下來時,輸入框留著使用者打的內容,不還原成伺服器的值;輸入框標示錯誤狀態,訊息畫在該欄位下方。使用者一修改該欄位就清掉錯誤。中欄任務列顯示的仍是伺服器的值。

**錯誤訊息的位置。** 欄位層級的錯誤畫在該欄位下方;其餘(404、500、網路失敗)顯示在中欄新增列下方。錯誤代碼在 `src/modules/tasks/lib/errors.ts` 轉成中文。

描述是純文字,不做 Markdown 渲染。

## 掛載與對話框

**右欄的狀態生命週期綁在掛載上。** `TaskDetail` 以 `key={task.id}` 掛載,切換任務時欄位草稿、錯誤訊息、確認彈窗狀態隨卸載清除,不要另外寫 effect 逐一清。

**對話框一律經 `dialog.close()` 關閉。** 確定、清除、取消、Esc、背景點擊走同一條路徑:先 `close()`,再由 `<dialog>` 的 close 事件通知父層,並在 close 事件中明確把焦點移回觸發鈕;會卸載觸發鈕的動作(如確認刪除)除外。不要讓父層直接卸載開啟中的 `<dialog>`。

## 寫入佇列與焦點遞補

**任務寫入由 `ThreeColumnLayout` 排隊。** `mutate` 被呼叫的當下(事件處理中)記錄焦點所在的任務、它在中欄的索引、焦點在哪一類控制項(中欄勾選框、中欄的列、右欄),連同寫入一起排入佇列。重抓完成後,若該任務已不在目前視圖的清單裡、且焦點已掉到 body,焦點移到遞補列(下一列 → 上一列 → 中欄容器);原本在勾選框就移到遞補列的勾選框,其他情況移到遞補列的標題。刪除、勾完成、改欄位離開篩選共用這一套,`handleDelete` 不自己處理焦點。任務仍在視圖裡時不動焦點。

## 批次貼上

中欄新增列與 checklist 新增列共用 `useBulkPaste`(解析在 `src/modules/tasks/lib/bulk.ts` 的 `parseBulkLines`)。

- 綁在輸入框的 `paste` 事件,只取 `text/plain`。切出 2 到 100 行才攔下來跳確認框;單行照瀏覽器原本的行為貼入,超過 100 行也不攔(等同一般貼上,不建立上百筆)。
- 確認框用 `ConfirmDialog`(`tone="action"`):確認 = 每一行建立一筆,走批次端點、整批成功才出現;取消(含 Esc、點背景)= 整段換行改成空白,當成一個標題插進貼上當下的游標位置。預設焦點在取消鈕。
- 中欄新增列:每一筆套用新增列目前草稿的日期與優先級,成功後草稿的這兩項清掉,輸入框裡原本打的字不動。
- 關閉後焦點回到被貼上的輸入框。失敗時訊息顯示在中欄新增列下方,確認框照樣關閉。

## 中欄過場

**中欄任務列進出有過場。** 列離開清單(勾完成、改欄位離開篩選、刪除)時淡出並收起高度,新進入的列淡入;時長與曲線用 `globals.css` 的 `--motion-duration`、`--motion-easing`。`TaskList` 比對前後兩次畫出的列(看 id 序列,不看陣列參考),把離開的列以退場列(`key` 前綴 `exiting-`)畫在原位置(留在它原本所在的那個區塊裡),收完高度後移除;任務只是換區塊或換順序(改排序、置頂、改優先級)時沒有過場,直接到新位置;換檢視、首次載入、`prefers-reduced-motion: reduce` 時不產生退場列,直接切換。退場列不帶 `data-task-id` 且 `inert`:遞補焦點的計算看不到它,焦點也落不到它身上。動畫不擋寫入,連續操作時前一輪的退場列直接被新畫面取代。
