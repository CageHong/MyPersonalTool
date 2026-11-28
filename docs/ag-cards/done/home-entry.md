# 開發任務:首頁第一段,只有工具入口(home-entry)

## 0. 準備(第一步)

```bash
git switch -c gemini/home-entry main
```

- 只在這個 worktree(`~/Developer/TT/gemini/personal-tools`)工作。資料夾預設指向旁邊的 `~/Developer/TT/gemini/personal-tools-data/`(假資料)。不要設定 `PERSONAL_TOOLS_DATA_DIR`、`FINANCE_DB_PATH`、`PACR_DATA_DIR`,不要開啟這個 worktree 以外的任何路徑。
- 規則照 `AGENTS.md`;本卡跟它衝突時以本卡為準。
- `main` 必須包含 `e84ed6b`(首頁的平台決策);沒有的話先停下來在回報寫明。

## 目標

現在根路徑 `/` 只轉址到 `/tasks`。換成一個首頁,上面是各工具的入口。這是首頁的第一段:**不顯示任何資料**,只有入口;摘要小工具是之後的第二段,不在這張卡。

1. `src/app/page.tsx` 拿掉 `redirect`,改成首頁:標題(`personal-tools`)+ 每個工具一個入口。目前兩個工具:
   - 任務(`/tasks`):一句說明,例如「待辦、重複任務、習慣」
   - finance(`/finance`):一句說明,例如「複式簿記記帳」
2. 工具清單是 `src/app/page.tsx` 裡的一個常數陣列(`{ href, name, description }`),加工具 = 多一個元素。不要做設定檔、不要從資料庫讀。
3. 入口用 `next/link`;整個入口區塊都可以點(不是只有文字)、鍵盤可以用 Tab 移過去並看得到焦點外框。
4. 這頁是 Server Component(不需要 `'use client'`):沒有 state、不讀網址參數、不呼叫 API。
5. 樣式:新增 `src/app/page.module.css`,只用 `globals.css` 語意層的變數(`--color-*`、`--space-*`、`--text-*`、`--radius*`、`--focus-ring-*`)。不新增 token、不改 `globals.css`。版面:置中的窄欄,入口是一張張的卡片(框線 + hover 換底色),手機寬度時一欄。
6. 文件:`docs/platform/decisions.md` §4 那一列已經寫好首頁的決策,不用改;`docs/platform/backlog.md`「待做」的首頁那條,改成「第一段完成,第二段待做」。

## 背景(相關規則、文件)

- `CLAUDE.md`(平台規則:樣式規則、風險分級)、`docs/platform/decisions.md` §4(首頁的決策:每個工具提供小工具元件與摘要 API,首頁只負責排版;這張卡還沒有小工具)
- 首頁屬於平台,不屬於任何工具:不要匯入 `src/modules/` 底下任何東西。

## 可以改的檔案

- `src/app/page.tsx`
- `src/app/page.module.css`(新增)
- `docs/platform/backlog.md`(只改首頁那一條)

## 不能改的檔案

- `src/modules/`(任何工具的程式與元件,包括在工具頁面裡加「回到首頁」的連結:那是另一個任務)
- `src/app/tasks/`、`src/app/finance/`、`src/app/api/`、`src/app/layout.tsx`
- `src/app/globals.css`、`src/platform/`、`packages/`
- `AGENTS.md`、`CLAUDE.md`、`.claude/rules/`、`docs/platform/decisions.md`

## 完成條件

- 先跑 `npx next typegen`,再讓 `npx tsc --noEmit`、`npm run lint`、`npm test` 全過;`npx next build` 的輸出裡 `/` 是靜態頁面(`○`)。
- `npm run start` 開 `/`:兩個入口都能點到對應的工具;用鍵盤 Tab 看得到焦點外框;把視窗縮到手機寬度確認版面。結果寫進回報。
- 在你的分支上 commit(訊息前綴 `platform:`,英文)。
- 在本卡底部寫回報。

## 回報(Gemini 填寫)

- 做了什麼(每個檔案一行):
  - `src/app/page.tsx`:移除 `redirect('/tasks')`,改為靜態 Server Component 首頁,以常數陣列 `TOOLS` 定義「任務」(`/tasks`)與「finance」(`/finance`)兩個工具入口,並用 `next/link` 渲染整塊可點擊卡片。
  - `src/app/page.module.css`:新增首頁樣式,只引用 `src/app/globals.css` 語意層變數(`--color-*`、`--space-*`、`--text-*`、`--weight-*`、`--radius`),排版為置中窄欄卡片清單且在手機寬度下自動轉為單欄。
  - `docs/platform/backlog.md`:將「待做」中的首頁項目更新為「第一段(只有工具入口)完成;第二段待做」。
- 沒做什麼、為什麼:
  - 未做各工具的摘要小工具與「回到首頁」導覽連結:依任務卡規定,首頁第一段只放工具入口、不顯示資料,工具內回首頁連結屬於另一個任務。
- 疑問:
  - 無。
- 手動確認的結果(入口、鍵盤、手機寬度):
  - 以 `npm run build` + `npm run start` 啟動正式環境伺服器並開啟 `/`:
    1. 入口點擊:點擊「任務」卡片(含說明與內距區域)導向 `/tasks`,點擊「finance」卡片導向 `/finance`(`http://localhost:3102/finance/transactions`)。
    2. 鍵盤操作:按 `Tab` 依序聚焦至「任務」與「finance」兩張卡片,兩者皆顯示清晰的 `:focus-visible` 焦點外框(`outline: 2px solid var(--color-focus-ring)`)。
    3. 手機寬度:將視窗縮至 `375x667` 時,兩張卡片排成垂直單欄(寬度皆為 `343px`,左右留白各 `16px`),無水平捲軸或溢出(`scrollWidth <= clientWidth`)。
- tsc / lint / test / build 結果:
  - `npx next typegen`:通過(`✓ Types generated successfully`)
  - `npx tsc --noEmit`:通過(0 error)
  - `npm run lint`:通過(0 error、0 warning)
  - `npm test`:通過(420 tests、59 suites、420 pass、0 fail)
  - `npm run build`:通過,路由表顯示 `┌ ○ /` 為靜態頁面(`○ (Static) prerendered as static content`)
  - Commit:`46199d7` (`platform: add tool entry home page at root path` on branch `gemini/home-entry`)
