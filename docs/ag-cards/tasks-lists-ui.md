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

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
