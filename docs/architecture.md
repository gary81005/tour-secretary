# 程式架構

這份說明各部分怎麼接起來。名詞看 [CONTEXT.md](../CONTEXT.md)，每個決定的理由看 [docs/adr/](adr/)，會讓 build 失敗的工具鏈限制與寫法規則看 [CLAUDE.md](../CLAUDE.md)。

## 打開一個頁面

```text
瀏覽器
  → src/proxy.ts              決定語系、刷新登入 session；沒登入就導去 /login
  → app/[locale]/…/page.tsx   讀網址參數，在 <Suspense> 裡呼叫查詢
  → src/data/*.ts             向 Supabase 查資料（server-only）
  → Postgres 的 RLS           只回傳自己是成員的行程
  → src/lib/*                 純函式整理資料：分組、排序、今天是第幾天…
  → 元件                       顯示
```

- 頁面檔只負責查資料、組畫面，顯示用的元件放在 `_components/` 或 `src/components/`。
- 開啟了 Cache Components：讀 cookie 的元件一定要包在 `<Suspense>` 裡；目前時間（`new Date()`）要在讀過資料之後才取。
- 同一個請求裡 layout 與頁面都要的資料（`getTrip`、`getTripDays`），用 React 的 `cache()` 包起來，只查一次。
- 向 Google 查的資料（營業時間、地址、移動時間：`data/places.ts`、`data/routes.ts`）不 await，把 Promise 交給元件用 `use()` 等，頁面先顯示，查到再串流進來。

## 送出一個變更

```text
表單或按鈕（Client Component）
  → useFormSubmit / startTransition   送出；驗證失敗時保留使用者的輸入
  → src/actions/*.ts                  'use server'：zod 驗證、重新確認登入
  → Supabase                          一般的 insert / update，或呼叫 RPC（supabase/migrations 裡的函式）
  → RLS 與函式內的權限檢查
  → refresh()                         讓目前的頁面重新讀取
  → 回傳 ActionResult / FormResult    畫面顯示成功提示或錯誤
```

- 牽涉多張表、要在同一個 transaction 完成的（存項目連同地點與備案、匯入、改日期、調整行程）寫成 RPC；單純改一欄的直接 update。
- 打勾完成、跳過、拖拉排序用 `useOptimistic` 先顯示結果，伺服器失敗時自動還原（`hooks/use-day-item-changes.ts`）。
- 刪除是軟刪除（填 `deleted_at`），提示框可以「復原」。

## 呼叫 AI

```text
按鈕（Client Component）
  → src/actions/*.ts                   'use server'：zod 驗證、重新確認登入、組出要給 AI 的資料
  → services/ai/generate.ts            generateWithAi()
      → reserve_ai_usage()             預留一次（同一個人的鎖裡數次數）；用完回傳 aiQuotaExceeded
      → Anthropic API                  claude-opus-5-5，結構化輸出（zod schema），被拒絕時自動改用其他模型
      → complete_ai_usage()            成功：補上模型與 token 數（不存內容）
      → release_ai_usage()             失敗：刪掉預留，不算次數
  → 回傳結果與剩餘次數                  畫面預覽，使用者確認後才走一般的寫入流程
```

- AI 只產生資料，不直接寫入行程：匯入沿用匯入預覽，調整沿用調整方案的預覽與 `apply_trip_adjustment`。
- API 錯誤、逾時、拒絕、到達每月預算上限都回傳 `aiUnavailable`，不算次數；伺服器只記錄錯誤狀態，不記錄送出的內容。
- 沒有 `ANTHROPIC_API_KEY` 時 `getAnthropicApiKey()` 是 null，頁面隱藏 AI 按鈕。頁面用 `data/ai.ts` 的 `getAiRemaining()` 取得「今天還能用幾次」（null 時隱藏），呼叫後以回傳的剩餘次數更新。
- 呼叫 AI 的 Server Action 所在的頁面要設 `export const maxDuration = 300`（一次最長 120 秒，失敗再試一次）。行程底下的頁面由 `[tripId]/layout.tsx` 設定（頁面會繼承 layout 的設定）。

### AI 匯入

```text
xlsx-file-picker      readWorkbook → parseWorkbook → aiSourceOf()        瀏覽器：範本解析不了的儲存格轉成文字
  └ 預覽頂端 AiInterpretPanel「用 AI 解讀」
paste-text-form       貼上的文字
  → actions/ai-import.ts               interpretImportWithAi()：送出的內容上限 20,000 字
      → lib/ai/import-prompt.ts        提示；leftover 附上範本已解析的天與項目（scheduleSummary）
      → generateWithAi()               schema：leftover 用 aiSupplementSchema，整份檔案與貼上的文字用 aiItinerarySchema
      → toAiDraft()                    截斷長度、丟掉格式不對的列，key 以 AI! 開頭
  → mergeAiDraft() / withAiDraft()     合併進預覽（標「AI」），之後和 xlsx 匯入相同（planImport → import_trip）
```

- leftover 只附加住宿、提醒事項、備案、旅伴限制，不改範本解析出的天與項目；整份檔案與貼上的文字整份換成 AI 的結果。
- AI 沒有解讀出的類別維持 null：覆蓋模式下 null 是「不替換」，空陣列會把行程裡那一類清空。

### AI 提案（臨時事件）

```text
「回報狀況」→「請 AI 提案」（預先帶入「現在」的項目）／行程選單「請 AI 調整行程」
  → adjust/ai-adjust-panel.tsx         描述發生什麼事；之後可以補一句意見「重新提案」
  → actions/ai-adjustment.ts           proposeAdjustmentWithAi()
      → data/offline.ts                getOfflineSnapshot()：行程快照，沒有 Google 的資料
      → buildAdjustmentContext()       今天到行程結束（每一天依自己的時區）；項目代號是 id 前 8 碼
      → generateWithAi()               aiAdjustmentSchema（effort high）
      → toAdjustmentProposal()         代號換成 id 與 updated_at，檢查規則，產生預覽的變動
  → PlanPreview + 「套用」             actions/adjustments.ts 的 applyAdjustment()（和 M6 相同，可以復原）
```

- 給 AI 的內容依序是旅伴限制、提醒事項、住宿、每日行程；超過 40,000 字時只給前面的天，沒給的天不能調整。資料包進標籤時用 `lib/ai/tagged.ts`，資料不能提早結束標籤。
- 「只能改今天到行程結束」、已完成或已跳過的項目不能改、一個項目只能出現在一個操作裡，都在 `toAdjustmentProposal()` 檢查；不合規則的操作丟掉並告訴使用者幾個。`applyAdjustment()` 不另外檢查日期（手動工具也用它）。
- 新增項目的操作排在最後：取代項目的備案會把同時段後面的項目往後挪、改到 `updated_at`，排在前面會讓之後的操作對不上（40001）。

## 錯誤怎麼顯示到畫面

| 來源        | 經過                                                                               | 翻譯                                     |
| ----------- | ---------------------------------------------------------------------------------- | ---------------------------------------- |
| 欄位驗證    | zod schema（`lib/trip/schemas.ts`）的 message 就是翻譯 key → `fieldErrorsOf()`     | `messages/zh-TW/validation.json`         |
| 資料庫函式  | `RAISE EXCEPTION` 的錯誤碼或訊息 → `rpcErrorKey()`（`lib/rpc-errors.ts`）          | `messages/zh-TW/common.json` 的 `errors` |
| 其他 action | action 直接回傳 `ActionErrorKey`（`lib/form.ts`），例如 `unauthorized`、`notFound` | 同上                                     |

新增一種資料庫錯誤要改四個地方：migration 的 `RAISE`、`rpcErrorKey()`、`ActionErrorKey`、`common.json` 的 `errors`。

## 權限

| 層       | 做什麼                                                                                              | 位置                                |
| -------- | --------------------------------------------------------------------------------------------------- | ----------------------------------- |
| proxy    | 沒登入就導去登入頁（樂觀檢查）                                                                      | `src/proxy.ts`、`lib/auth/paths.ts` |
| 伺服器端 | 每個 Server Action 用 `getSignedInClient()` 重新確認登入；頁面的查詢沒登入時由 RLS 擋下，查不到資料 | `lib/auth/session.ts`               |
| 資料庫   | **真正把關**：RLS 判斷是不是成員；只有主辦人能做的函式開頭呼叫 `ensure_trip_owner()`                | `supabase/migrations/`              |

畫面上依 `isTripOwner()` 隱藏主辦人專屬的按鈕，只是為了不讓旅伴看到用不到的功能，不是權限檢查。細節見 ADR 0005。

## 這種程式放哪裡

| 要寫的東西                   | 放哪裡                                           | 例子                                       |
| ---------------------------- | ------------------------------------------------ | ------------------------------------------ |
| 頁面、共用的頁首             | `app/[locale]/…/page.tsx`、`layout.tsx`          | `trips/[tripId]/layout.tsx`                |
| 只有一個路由用到的元件       | 該路由的 `_components/`                          | `trips/[tripId]/_components/item-form.tsx` |
| 好幾個分支路由共用的元件     | `src/components/`                                | `components/itinerary/item-card.tsx`       |
| 讀取資料                     | `src/data/`                                      | `data/trips.ts`                            |
| 寫入資料                     | `src/actions/`                                   | `actions/items.ts`                         |
| 呼叫外部 AI（server-only）   | `src/services/ai/`                               | `services/ai/generate.ts`                  |
| 純邏輯、zod schema、共用型別 | `src/lib/<領域>/`，測試在 `tests/<領域>/`        | `lib/trip/item-order.ts`                   |
| 共用的 client hook           | `src/hooks/`                                     | `hooks/use-form-submit.ts`                 |
| 資料表、RLS、RPC             | `supabase/migrations/`，測試在 `supabase/tests/` | `20261106000001_save_item.sql`             |
| 畫面上的文字                 | `messages/zh-TW/<namespace>.json`                | `messages/zh-TW/trips.json`                |

`_components/` 的引用範圍等細節規則見 CLAUDE.md「Source layout」。

## 各功能從哪裡開始看

| 功能                             | 主要檔案                                                                                                                                  | ADR  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 行程、天、改日期                 | `data/trips.ts`、`actions/trips.ts`、`actions/days.ts`、`lib/trip/trip-dates.ts`                                                          | 0004 |
| 時區與「今天是第幾天」           | `lib/trip/timezones.ts`、`lib/trip/trip-phase.ts`                                                                                         | 0004 |
| 項目、時段、拖拉排序             | `actions/items.ts`、`lib/trip/item-order.ts`、`lib/trip/time-slot.ts`、`[tripId]/_components/day-items.tsx`、`sortable-slots.tsx`         | 0004 |
| 項目表單（地點、備案）           | `[tripId]/_components/item-form.tsx`、`item-places-field.tsx`、`item-fallbacks-field.tsx`、`lib/trip/item-form.ts`                        | 0004 |
| 旅伴與邀請                       | `data/members.ts`、`actions/members.ts`、`(app)/invite/`、`[tripId]/members/`                                                             | 0005 |
| 地圖（搜尋、營業時間、移動時間） | `lib/maps/`、`data/places.ts`、`data/routes.ts`、`data/day-maps.ts`                                                                       | 0006 |
| xlsx 匯入                        | `lib/import/`、`actions/imports.ts`、`trips/_components/import/`                                                                          | 0008 |
| 落後提醒與臨時調整               | `lib/trip/adjustments.ts`、`actions/adjustments.ts`、`[tripId]/_components/adjust/`                                                       | 0009 |
| 「現在／下一站」                 | `lib/trip/progress.ts`、`components/itinerary/now-card.tsx`                                                                               | 0010 |
| 離線                             | `public/sw.js`、`lib/offline/`、`app/[locale]/offline/`                                                                                   | 0010 |
| AI（次數、呼叫 Claude）          | `services/ai/`、`lib/ai/`、`data/ai.ts`、`hooks/use-ai-request.ts`、`trips/_components/ai-usage-note.tsx`                                 | 0007 |
| AI 提案（臨時事件）              | `lib/trip/ai-adjustment.ts`、`lib/ai/adjustment-prompt.ts`、`actions/ai-adjustment.ts`、`[tripId]/_components/adjust/ai-adjust-panel.tsx` | 0007 |
| AI 匯入                          | `lib/import/ai-source.ts`、`ai-draft.ts`、`loaded-file.ts`、`actions/ai-import.ts`、`trips/_components/import/ai-*.tsx`                   | 0007 |

## 測試

- `tests/`（`npm test`）：Vitest，只測 `src/lib/` 的純邏輯，資料夾和 `src/lib/` 對應。
- `supabase/tests/`（`npm run db:test`，需要 Docker）：SQL 回歸測試，用不同身分（主辦人、旅伴、外人、未登入）驗證 RLS 與 RPC。
- 畫面沒有自動化測試，改了畫面要自己打開確認。
