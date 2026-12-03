'use server';

import { z } from 'zod';
import { getOfflineSnapshot } from '@/data/offline';
import { ADJUSTMENT_SYSTEM_PROMPT, buildAdjustmentPrompt } from '@/lib/ai/adjustment-prompt';
import { MAX_COMMENT_LENGTH, MAX_EVENT_LENGTH } from '@/lib/ai/limits';
import { getSignedInClient } from '@/lib/auth/session';
import type { ActionErrorKey } from '@/lib/form';
import {
  aiAdjustmentSchema,
  buildAdjustmentContext,
  toAdjustmentProposal,
  type AdjustmentProposal,
} from '@/lib/trip/ai-adjustment';
import { generateWithAi } from '@/services/ai/generate';

// 臨時事件的 AI 提案（ADR 0007 Q12–Q14）：伺服器讀今天到行程結束的行程，交給 Claude 產生調整方案。
// 不寫入資料庫；使用者在預覽中按「套用」才走 M6 的 applyAdjustment（actions/adjustments.ts）。

// 上一次的提案原樣交回來（proposal 是這個 action 回傳的 previous），重新提案時給 AI 參考。
const MAX_PREVIOUS_LENGTH = 30_000;

const inputSchema = z.object({
  tripId: z.uuid(),
  event: z.string().trim().min(1).max(MAX_EVENT_LENGTH),
  // 「回報狀況」的「請 AI 提案」帶入「現在」的項目；行程選單的「請 AI 調整行程」是 null。
  currentItemId: z.uuid().nullable(),
  previous: z
    .object({
      proposal: z.string().max(MAX_PREVIOUS_LENGTH),
      comment: z.string().trim().max(MAX_COMMENT_LENGTH).nullable(),
    })
    .nullable(),
});

export type AiAdjustmentInput = z.input<typeof inputSchema>;

export type AiAdjustmentResult =
  | {
      ok: true;
      proposal: AdjustmentProposal;
      // 重新提案時原樣交回來
      previous: string;
      remaining: number;
    }
  | { ok: false; error: ActionErrorKey };

export async function proposeAdjustmentWithAi(
  input: AiAdjustmentInput,
): Promise<AiAdjustmentResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'invalidPlan' };
  const { tripId, event, currentItemId, previous } = parsed.data;

  const supabase = await getSignedInClient();
  if (!supabase) return { ok: false, error: 'unauthorized' };

  // 看不到的行程（RLS）是 null。和離線快照相同：只有我們自己存的資料，沒有 Google 的資料（ADR 0007 Q13）。
  const snapshot = await getOfflineSnapshot(tripId);
  if (!snapshot) return { ok: false, error: 'notFound' };
  const context = buildAdjustmentContext(snapshot, new Date(), currentItemId);
  if (!context) return { ok: false, error: 'aiNothingToAdjust' };

  const result = await generateWithAi({
    supabase,
    feature: 'adjustment',
    tripId,
    effort: 'high',
    system: ADJUSTMENT_SYSTEM_PROMPT,
    prompt: buildAdjustmentPrompt({
      context: context.text,
      event,
      previous: previous && { proposal: previous.proposal, comment: previous.comment || null },
    }),
    schema: aiAdjustmentSchema,
  });
  if (!result.ok) return result;

  return {
    ok: true,
    proposal: toAdjustmentProposal(result.data, context),
    previous: JSON.stringify(result.data),
    remaining: result.remaining,
  };
}
