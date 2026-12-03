import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_DAILY_LIMIT, remainingAiUses } from '@/lib/ai/quota';
import type { Database } from '@/types/database';

// AI 次數紀錄（ai_usage，ADR 0007「M7 細節」Q2、Q15）。只記 token 數，不存內容。
// 呼叫前預留一次（reserveAiUse），成功後補上 token 數（completeAiUse），失敗時刪掉（releaseAiUse）。

export type AiFeature = Database['public']['Enums']['ai_feature'];

export type AiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
};

export type AiReservation =
  | { ok: true; usageId: string; remaining: number }
  | { ok: false; error: 'aiUnavailable' | 'aiQuotaExceeded' };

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

// 預留一次。資料庫在同一個人的鎖裡數次數再寫入，同時送出也不會超過上限。
export async function reserveAiUse(
  supabase: SupabaseClient<Database>,
  { tripId, feature }: { tripId: string | null; feature: AiFeature },
): Promise<AiReservation> {
  const { data, error } = await supabase.rpc('reserve_ai_usage', {
    // 產生的型別把參數都標成必填；新建行程的匯入要傳 null（資料庫接受）。
    p_trip_id: tripId as string,
    p_feature: feature,
    p_daily_limit: AI_DAILY_LIMIT,
  });
  if (error?.message === 'ai_quota_exceeded') return { ok: false, error: 'aiQuotaExceeded' };
  const reservation = data?.[0];
  if (error || !reservation) {
    console.error('reserve_ai_usage failed', error?.message ?? 'no row');
    return { ok: false, error: 'aiUnavailable' };
  }
  return { ok: true, usageId: reservation.usage_id, remaining: reservation.remaining };
}

// 成功產生結果後補上模型與 token 數。失敗不影響已經產生的結果（預留仍算一次）。
export async function completeAiUse(
  supabase: SupabaseClient<Database>,
  usageId: string,
  usage: AiUsage,
): Promise<void> {
  const { error } = await supabase.rpc('complete_ai_usage', {
    p_usage_id: usageId,
    p_model: usage.model,
    p_input_tokens: usage.inputTokens,
    p_output_tokens: usage.outputTokens,
    p_cache_read_tokens: usage.cacheReadTokens,
    p_cache_creation_tokens: usage.cacheCreationTokens,
  });
  if (error) console.error('complete_ai_usage failed', error.message);
}

// 失敗時刪掉預留，不算次數。刪除失敗時，預留 10 分鐘後不再計入。
export async function releaseAiUse(
  supabase: SupabaseClient<Database>,
  usageId: string,
): Promise<void> {
  const { error } = await supabase.rpc('release_ai_usage', { p_usage_id: usageId });
  if (error) console.error('release_ai_usage failed', error.message);
}
