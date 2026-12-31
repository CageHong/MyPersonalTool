# UI:目標

規則與理由見 `docs/tasks/decisions.md` §6e。網址 `?view=goals&goal=ID`;進入這個視圖才抓 `GET /api/tasks/goals`,寫入走 `ThreeColumnLayout` 的佇列,成功後整份重抓。

**中欄**(`GoalList`):頂端新增列(`NewNameForm`,與習慣共用)只填標題,成功後選取它,焦點留在輸入框。下方依狀態分區(進行中、暫停、已達成、已放棄),沒有目標的區不顯示。每列是標題、類型、目標日。

**右欄**(`GoalDetail`,`key={goal.id}`):標題、描述、目標日失焦即存,狀態、類型點選即存,類型下方有一行說明。改狀態後目標換區,選取不變。

底部的刪除經 `ConfirmDialog` 確認後直接硬刪,焦點落到遞補的列(同習慣)。
