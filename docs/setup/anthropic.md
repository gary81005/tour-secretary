# Anthropic API 設定

M7 的 AI 匯入與 AI 提案使用 Anthropic API（ADR 0007）。金鑰只在伺服器端使用；沒有設定金鑰時 app 照常運作，只是不顯示 AI 功能。

## 1. 建立專用的 workspace

到 [Claude Console](https://platform.claude.com/settings/workspaces) 的 Workspaces，建立 `tour-secretary`。每月預算上限設在 workspace 上，這個 app 的用量不會和其他專案混在一起。

## 2. 建立金鑰

[API Keys](https://platform.claude.com/settings/keys) →「Create Key」：

- Workspace：選 `tour-secretary`（**不要用 Default**，否則第 3 步的上限管不到）。
- 名稱：`tour-secretary-server`

金鑰只會顯示一次，直接貼到第 4 步的位置。

## 3. 每月預算上限

[Spend limits](https://platform.claude.com/settings/spend-limits) → 選 `tour-secretary` workspace → Monthly spend limit 旁的「Set limit」，建議 **US$20**。

- 到達上限後 API 回傳 400（`You have reached your specified API usage limits`），app 顯示「AI 暫時無法使用」，不算次數，下個月自動恢復。
- 組織本身也有依用量等級（tier）的每月上限，到達時回傳 429，每月 1 日 00:00（UTC）重算；app 一樣顯示「AI 暫時無法使用」。
- 用量的 email 通知只有月結（invoiced）的組織才有，其他情況要自己到 Console 的 Usage 頁查看。

### 大約的費用

模型是 `claude-opus-5-5`（每百萬 token：輸入 US$4、輸出 US$20，推理過程算在輸出）。下面是估計，實際依內容長短而定，以 Console 的 Usage 為準：

| 功能                      | 每次大約   |
| ------------------------- | ---------- |
| AI 提案（推理深度 high）  | US$0.1–0.3 |
| AI 解讀（上限 20,000 字） | US$0.1–0.5 |

每人每天最多 20 次（app 內的限制），US$20 的上限大約是 50 到 200 次。

## 4. 放金鑰

- 本機：`.env.local` 加上 `ANTHROPIC_API_KEY=...`。**不要加 `NEXT_PUBLIC_` 前綴**，否則金鑰會被打包進瀏覽器端程式碼。
- Vercel：Project Settings → Environment Variables，加同名變數（Production 與 Preview）。改完要重新部署才會生效。

## 資料

- 送給 Anthropic 的只有使用者按下 AI 按鈕時的內容（要解讀的檔案內容，或今天到行程結束的行程），畫面上會註明。
- 資料庫的 `ai_usage` 只記使用者、行程、功能、模型、token 數與時間，不存提示與 AI 的回覆；90 天後由每天的清理排程刪除。
