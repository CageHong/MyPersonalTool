# UI:自訂清單、資料夾與收集箱

自訂清單的左欄結構、管理選單、已歸檔唯讀行為與任務移到清單。決策理由見 `docs/tasks/decisions.md` §6i。

## 左欄結構(`CategoryColumn`)

由上到下:
1. 智慧檢視上群組:`收集箱`(`inbox`)、`今天`(`today`)、`未來 7 天`(`next7`)、`全部未完成`(`open`),右側顯示未完成筆數(重複任務收合後算一筆,0 不顯示)。
2. 分隔線。
3. 清單區:標題旁有 `＋` 按鈕開啟新增選單(新增清單／新增資料夾),依 `sidebarTree` 交錯排列最上層資料夾與未歸檔清單。資料夾可點擊展開／收合,清單右側顯示未完成筆數。
4. 分隔線。
5. `習慣`(`habits`,不顯示筆數)。
6. 底部群組:`已歸檔`(有歸檔清單時顯示,可展開／收合)、`已完成`(`done`)、`提醒`(`reminders`)、`垃圾桶`(`trash`),皆不顯示筆數。

資料夾與「已歸檔」區的收合狀態存進瀏覽器 `localStorage`(key `'tasks:lists-collapse'`),第一次 render 一律展開,掛載後才讀取,避免 SSR 與 hydration 不一致。

## 清單與資料夾管理

- 列尾 `⋯` 按鈕(滑鼠移上、聚焦、目前選取列時顯示;觸控裝置 `@media (hover: none)` 常駐顯示)與右鍵皆開啟同一個 `ListManageMenu`:
  - 未歸檔清單:改名、移到資料夾(含移出資料夾)、歸檔、刪除。
  - 已歸檔清單:取消歸檔、刪除。
  - 資料夾:改名、刪除。
- 新增清單、新增資料夾、改名共用 `ListNameDialog`(`<dialog>`),送出失敗時保留輸入值並顯示中文錯誤訊息(`lib/errors.ts`)。
- 刪除清單跳 `ConfirmDialog` 確認,顯示實際會進垃圾桶的筆數(`trashCountOnDeleteList`,扣除進行中重複規則今天之後未完成的實例);若正在檢視該清單,刪除後切回收集箱(`view=inbox`)。刪除資料夾、歸檔、取消歸檔不跳確認。

## 網址、新增預設與已歸檔唯讀

- 收集箱為 `?view=inbox`,自訂清單為 `?view=list&list=<id>`;清單不存在或 id 無效時回到預設視圖(`open`)。
- 新增列(`NewTaskForm`)與批次貼上皆套用 `newTaskDefaults`:在今天／未來 7 天新增預設截止日今天、進收集箱;在自訂清單新增預設無日期、進該清單;在收集箱／全部未完成新增預設無日期、進收集箱。
- 點進已歸檔清單時,中欄(`TaskList`)與右欄(`TaskDetail`)呈唯讀狀態:中欄不顯示新增列與勾選框,標題下方顯示「已歸檔」提示與「取消歸檔」按鈕;右欄不可編輯、不顯示刪除。

## 移到清單

- 右欄「清單」選單(`ListPickerDropdown`)與中欄任務列右鍵選單(`TaskContextMenu`)共用 `ListPickerOptions`,僅列出收集箱與未歸檔清單。
- 一般任務送 `PATCH /api/tasks/tasks/:id`;未完成的重複實例送 `PATCH /api/tasks/recurrence-rules/:ruleId` 改規則的 `listId`,並在右欄旁註「會套用到這個重複任務的所有未完成實例」。
- 已完成的重複實例與已歸檔清單、垃圾桶內的任務不提供「移到清單」。
- 寫入皆走 `ThreeColumnLayout` 既有佇列,成功後重抓 `GET /api/tasks/tasks` 與 `GET /api/tasks/lists`,任務離開目前視圖時照既有焦點遞補規則處理。
