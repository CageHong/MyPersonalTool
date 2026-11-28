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

## 回報(Gemini 填寫)
- 做了什麼(每個檔案一行):
- 沒做什麼、為什麼:
- 每個完成條件怎麼驗證的:
- 最可能出錯的地方:
- 疑問:
