import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { getAnthropicApiKey } from '@/services/ai/env';
import { getRemainingAiUses } from '@/services/ai/usage';

// AI 按鈕要不要顯示、今天還能用幾次（ADR 0007 Q2、Q4）。讀 cookie，呼叫端要放在 <Suspense> 裡。
// 沒有 ANTHROPIC_API_KEY，或查不到次數時回傳 null，畫面隱藏 AI 功能。
export async function getAiRemaining(): Promise<number | null> {
  // 先讀過 cookie，金鑰才會是請求時的環境變數（services/ai/env.ts）。
  const supabase = await createClient();
  if (!getAnthropicApiKey()) return null;
  return getRemainingAiUses(supabase);
}
