'use server';

import { z } from 'zod';
import { buildImportPrompt, IMPORT_SYSTEM_PROMPT } from '@/lib/ai/import-prompt';
import { getSignedInClient } from '@/lib/auth/session';
import type { ActionErrorKey } from '@/lib/form';
import {
  aiItinerarySchema,
  aiSupplementSchema,
  toAiDraft,
  type AiDraft,
} from '@/lib/import/ai-draft';
import { MAX_AI_SOURCE_LENGTH, MAX_SCHEDULE_SUMMARY_LENGTH } from '@/lib/import/ai-source';
import { localDate } from '@/lib/trip/timezones';
import { generateWithAi } from '@/services/ai/generate';

// AI 匯入（ADR 0007 Q5–Q11）：把 xlsx 範本解析不了的內容、整份 xlsx 或貼上的文字交給 Claude，
// 回傳匯入草稿，由瀏覽器合併進預覽（lib/import/ai-draft.ts 的 mergeAiDraft）。不寫入資料庫，
// 使用者在預覽確認後才走一般的匯入（actions/imports.ts）。

// 年份推斷用的「今天」：使用者都在台灣，和每天次數的重算時間一致（ADR 0007 Q2）。
const USER_TIMEZONE = 'Asia/Taipei';

const inputSchema = z
  .object({
    // 匯入成新行程時是 null。
    tripId: z.uuid().nullable(),
    source: z.enum(['leftover', 'file', 'text']),
    content: z.string().trim().min(1).max(MAX_AI_SOURCE_LENGTH),
    schedule: z.string().max(MAX_SCHEDULE_SUMMARY_LENGTH).nullable(),
  })
  .refine((input) => (input.source === 'leftover') === (input.schedule !== null));

export type AiImportInput = z.input<typeof inputSchema>;

export type AiImportResult =
  | { ok: true; draft: AiDraft; dropped: number; remaining: number }
  | { ok: false; error: ActionErrorKey };

export async function interpretImportWithAi(input: AiImportInput): Promise<AiImportResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalidImport' };
  const { tripId, source, content, schedule } = parsed.data;

  const supabase = await getSignedInClient();
  if (!supabase) return { ok: false, error: 'unauthorized' };

  // 匯入到既有行程：先確認看得到這個行程（RLS），再花 AI 的次數。
  let trip = null;
  if (tripId) {
    const { data } = await supabase
      .from('trips')
      .select('start_date, end_date')
      .eq('id', tripId)
      .is('deleted_at', null)
      .maybeSingle();
    if (!data) return { ok: false, error: 'notFound' };
    trip = { startDate: data.start_date, endDate: data.end_date };
  }

  const result = await generateWithAi({
    supabase,
    feature: 'import',
    tripId,
    effort: 'medium',
    system: IMPORT_SYSTEM_PROMPT,
    prompt: buildImportPrompt({
      source,
      content,
      schedule,
      trip,
      today: localDate(USER_TIMEZONE, new Date()),
    }),
    // 解讀剩餘內容時，AI 只能補住宿、提醒事項、備案、旅伴限制，不能改天與項目（ADR 0007 Q6）。
    schema: source === 'leftover' ? aiSupplementSchema : aiItinerarySchema,
  });
  if (!result.ok) return result;

  return { ok: true, ...toAiDraft(result.data), remaining: result.remaining };
}
