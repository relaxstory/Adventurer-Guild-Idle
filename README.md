# 冒險者公會 Idle

單機放置型公會經營遊戲的 PWA 原型（TypeScript + Vite + React，無後端）。

- 規格：[`docs/spec/`](docs/spec/)（V0.2），較新決議優先：[M4 戰鬥系統開發規格](docs/design/M4戰鬥系統開發規格.md) > [M2 規則修正暨 M3 開發交接](docs/design/M2規則修正暨M3開發交接.md)
- 目前進度：M4 完成 → [實作報告](docs/reports/M4-實作報告.md)、[M5 交接](docs/reports/M4-交接至M5.md)（歷次報告在 [`docs/reports/`](docs/reports/)）

## 指令

需要 Node 22.12 以上。

| 指令 | 用途 |
|---|---|
| `npm install` / `npm run dev` | 安裝／開發伺服器 |
| `npm run check` | lint、單元測試、型別檢查與建置 |
| `npm run test:e2e` | 建置後以 Chromium 執行端對端測試（首次需 `npx playwright install chromium`） |
| `npm run build` | 測試資料版，輸出 `dist/` |
| `npm run build:formal` | 只使用正式資料的版本，輸出 `dist-formal/` |

部署到任何 HTTPS 靜態網站即可；若在子路徑，建置時設定 `BASE_PATH=/子路徑/`。

## 架構

```text
src/domain/       型別、參數定義、規則（倉庫、圖鑑、GP、公會等級、商業、升階、擴建、商店、酒館、戰鬥）與亂數、資料驗證
src/data/formal/  正式資料：只放規格已寫明的內容，待決參數一律 null
src/data/demo/    測試資料：疊加在正式資料上，覆寫值自動標記為「測試值」
src/simulation/   事件引擎（線上與離線共用）
src/state/        指令、原子交易、新遊戲
src/persistence/  存檔格式、驗證、遷移、IndexedDB
src/app/          GameSession（載入／指令／存檔的唯一入口）、分頁鎖
src/ui/           畫面；只讀 snapshot、只送指令
src/pwa/          Service Worker 註冊與更新
```

`domain`、`data`、`simulation`、`state` 不得依賴 UI、瀏覽器 API 或存檔層，由 lint 強制。

### 開發約定

1. **數值不寫死在規則中。** 一律放入 `GameConfig`，並在 `data/formal/params.ts` 標明狀態與規格章節。
2. **待決項目在正式資料保持 `null`**，規則遇到 null 回傳 `not_configured`。測試值只寫在 `data/demo`。
3. **規則函式直接修改 `tx.draft`**，由 `transact` 提供副本，失敗時整份丟棄。
4. **入庫只走 `depositItem`**；GP 只由 `domain/collection.ts` 改變；公會等級只升不降。
5. **改變資源的指令一律經 `runCommand`**，等待材料或空位的行動才會自動恢復。
6. **存檔欄位有任何變動**，就提升 `SCHEMA_VERSION`、追加遷移函式並補測試；不可要求玩家重置。
7. **需要玩家確認的指令要帶上確認內容**（單價、目標階段、同意捨棄的物品）；與現況不符時拒絕執行，避免重複送出或狀態已變。
8. **百分比一律用整數**（15 = 15%），金額只在最後一步相除取整；同類加成一律相加。
9. **計時欄位**需納入 `simulation/advance.ts` 的 `shiftTimers`，否則裝置時間倒退時會出錯。
10. **亂數分三組**（戰鬥、商業、酒館），不可混用。
