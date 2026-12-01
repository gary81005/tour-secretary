import { useState, useTransition } from 'react';
import {
  interpretImportWithAi,
  type AiImportInput,
  type AiImportResult,
} from '@/actions/ai-import';
import type { ActionErrorKey } from '@/lib/form';
import type { AiDraft } from '@/lib/import/ai-draft';

// 今天還能用幾次（ADR 0007 Q2）。頁面查到初始值，每次呼叫後更新；沒有金鑰時整個是 null（不顯示 AI）。
export type AiQuota = {
  remaining: number;
  onRemainingChange: (remaining: number) => void;
};

// 呼叫 AI 匯入的 Server Action：送出中的狀態、失敗的訊息，並更新剩餘次數。
export function useAiImport(quota: AiQuota) {
  const [error, setError] = useState<ActionErrorKey>();
  const [isPending, startTransition] = useTransition();

  function interpret(
    input: AiImportInput,
    onSuccess: (result: { draft: AiDraft; dropped: number }) => void,
  ) {
    setError(undefined);
    startTransition(async () => {
      // 請求本身失敗（離線、平台的執行時間上限、重新部署後 action 失效）時沒有回傳值。
      const result = await interpretImportWithAi(input).catch((): AiImportResult => ({
        ok: false,
        error: 'aiUnavailable',
      }));
      if (!result.ok) {
        if (result.error === 'aiQuotaExceeded') quota.onRemainingChange(0);
        setError(result.error);
        return;
      }
      quota.onRemainingChange(result.remaining);
      onSuccess(result);
    });
  }

  return { interpret, isPending, error };
}
