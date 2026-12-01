import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { remainingAiUses } from '@/lib/ai/quota';
import type { Database } from '@/types/database';

// AI 次數紀錄（ai_usage，ADR 0007「M7 細節」Q2、Q15）。只記 token 數，不存內容。

export type AiFeature = Database['public']['Enums']['ai_feature'];

export type AiUsage = {
  tripId: string | null;
  feature: AiFeature;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
};

// 目前使用者今天還能用幾次；查不到時回傳 null（呼叫端當作 AI 暫時無法使用）。
export async function getRemainingAiUses(
  supabase: SupabaseClient<Database>,
): Promise<number | null> {
  const { data, error } = await supabase.rpc('ai_usage_today');
  if (error) {
    console.error('ai_usage_today failed', error.message);
    return null;
  }
  return remainingAiUses(data);
}

// 成功產生結果後記一筆。記錄失敗不影響已經產生的結果（只是這次不算次數）。
export async function recordAiUsage(
  supabase: SupabaseClient<Database>,
  usage: AiUsage,
): Promise<void> {
  const { error } = await supabase.rpc('record_ai_usage', {
    // 產生的型別把參數都標成必填；新建行程的匯入要傳 null（資料庫接受）。
    p_trip_id: usage.tripId as string,
    p_feature: usage.feature,
    p_model: usage.model,
    p_input_tokens: usage.inputTokens,
    p_output_tokens: usage.outputTokens,
    p_cache_read_tokens: usage.cacheReadTokens,
    p_cache_creation_tokens: usage.cacheCreationTokens,
  });
  if (error) console.error('record_ai_usage failed', error.message);
}
