import 'server-only';

// Anthropic API 的金鑰（docs/setup/anthropic.md）。沒有設定時回傳 null，
// 呼叫端隱藏所有 AI 功能（ADR 0007「M7 細節」Q4），不讓 build 失敗。
// 只在伺服器端讀：沒有 NEXT_PUBLIC_ 前綴，不會被打包進瀏覽器。要在讀過 cookies() 或
// Supabase 查詢之後才呼叫，才會在請求時讀到 Vercel 的環境變數，而不是 build 時的值。
export function getAnthropicApiKey(): string | null {
  return process.env.ANTHROPIC_API_KEY?.trim() || null;
}
