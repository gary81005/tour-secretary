// AI 次數（ADR 0007「M7 細節」Q2）：每人每天 20 次，Asia/Taipei 的午夜重算（ai_usage_today()）。
// 成功產生結果才算一次。呼叫前在資料庫預留（reserve_ai_usage），同時送出好幾個請求也不會超過上限。

export const AI_DAILY_LIMIT = 20;

// 今天還能用幾次。
export function remainingAiUses(usedToday: number): number {
  return Math.max(0, AI_DAILY_LIMIT - usedToday);
}
