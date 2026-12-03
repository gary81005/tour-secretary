import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { betaStandardSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/standard-schema';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import type { Database } from '@/types/database';
import { getAnthropicApiKey } from './env';
import { completeAiUse, releaseAiUse, reserveAiUse, type AiFeature, type AiUsage } from './usage';

// 呼叫 Claude 產生結構化資料（ADR 0007「M7 細節」Q3、Q15）。由 Server Action 呼叫：
// 呼叫前預留一次（同時送出也不會超過每天的上限），成功後補上 token 數；
// API 錯誤、逾時、拒絕、到達每月預算上限都回傳 aiUnavailable，並刪掉預留（不算次數）。

const MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 32000;
// 推理深度高的提案可能要一兩分鐘；SDK 遇到 429／5xx／逾時再重試一次。
const TIMEOUT_MS = 120_000;
const MAX_RETRIES = 1;

export type AiErrorKey = 'aiUnavailable' | 'aiQuotaExceeded';

export type AiResult<T> =
  { ok: true; data: T; remaining: number } | { ok: false; error: AiErrorKey };

export type GenerateOptions<Schema extends z.ZodType> = {
  supabase: SupabaseClient<Database>;
  feature: AiFeature;
  // 匯入成新行程時是 null
  tripId: string | null;
  effort: 'medium' | 'high';
  // 固定的指示放 system（可以被快取），這次的資料放 prompt。
  system: string;
  prompt: string;
  // 輸出的格式。用結構化輸出（output_config.format），API 保證回傳符合 schema 的 JSON，
  // SDK 再用 zod 驗證一次；zod 才有的限制（長度、範圍）不符時當作失敗。不要用 transform／preprocess。
  schema: Schema;
};

export async function generateWithAi<Schema extends z.ZodType>({
  supabase,
  feature,
  tripId,
  effort,
  system,
  prompt,
  schema,
}: GenerateOptions<Schema>): Promise<AiResult<z.output<Schema>>> {
  const apiKey = getAnthropicApiKey();
  if (!apiKey) return { ok: false, error: 'aiUnavailable' };

  const reservation = await reserveAiUse(supabase, { tripId, feature });
  if (!reservation.ok) return reservation;

  const result = await requestStructuredOutput({ apiKey, effort, system, prompt, schema });
  if (!result) {
    await releaseAiUse(supabase, reservation.usageId);
    return { ok: false, error: 'aiUnavailable' };
  }
  await completeAiUse(supabase, reservation.usageId, result.usage);
  return { ok: true, data: result.data, remaining: reservation.remaining };
}

// 呼叫 Claude；任何失敗（API 錯誤、逾時、拒絕、截斷、不符 schema）都回傳 null。
async function requestStructuredOutput<Schema extends z.ZodType>({
  apiKey,
  effort,
  system,
  prompt,
  schema,
}: Pick<GenerateOptions<Schema>, 'effort' | 'system' | 'prompt' | 'schema'> & {
  apiKey: string;
}): Promise<{ data: z.output<Schema>; usage: AiUsage } | null> {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });
  let message;
  try {
    message = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        // 安全分類器拒絕時，API 自動改用其他模型重跑同一個請求。
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort, format: betaStandardSchemaOutputFormat(schema) },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: prompt }],
      })
      .finalMessage();
  } catch (error) {
    logAiError(error);
    return null;
  }

  // refusal：所有模型都拒絕；max_tokens：輸出被截斷，JSON 不完整。
  if (message.stop_reason !== 'end_turn') {
    console.error(
      'AI generation stopped',
      message.stop_reason,
      message.stop_details?.category ?? '',
    );
    return null;
  }
  let data: z.output<Schema> | null;
  try {
    // SDK 用 Standard Schema 推導型別，和 z.output 相同，只是泛型時 TypeScript 推不出來。
    data = message.parsed_output as z.output<Schema> | null;
  } catch (error) {
    logAiError(error);
    return null;
  }
  if (data === null) {
    console.error('AI generation returned no structured output');
    return null;
  }

  return {
    data,
    usage: {
      // 改用其他模型重跑時，這裡是實際產生結果的模型。
      model: message.model,
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheCreationTokens: message.usage.cache_creation_input_tokens ?? 0,
    },
  };
}

// 只記錄狀態與 API 的錯誤訊息（例如到達每月預算上限），不記錄送出的內容。
function logAiError(error: unknown) {
  if (error instanceof Anthropic.APIError) {
    console.error('AI request failed', error.status ?? 'network', error.message);
  } else {
    console.error('AI request failed', error instanceof Error ? error.message : error);
  }
}
