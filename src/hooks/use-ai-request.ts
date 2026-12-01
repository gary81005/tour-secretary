import { useState, useTransition } from 'react';
import type { ActionErrorKey } from '@/lib/form';

// 今天還能用幾次（ADR 0007 Q2）。頁面查到初始值，每次呼叫後更新；沒有金鑰時整個是 null（不顯示 AI）。
export type AiQuota = {
  remaining: number;
  onRemainingChange: (remaining: number) => void;
};

type AiFailure = { ok: false; error: ActionErrorKey };

// 呼叫 AI 的 Server Action（AI 匯入、AI 提案）：送出中的狀態、失敗的訊息，並更新剩餘次數。
export function useAiRequest(quota: AiQuota) {
  const [error, setError] = useState<ActionErrorKey>();
  const [isPending, startTransition] = useTransition();

  function run<T extends { ok: true; remaining: number }>(
    request: () => Promise<T | AiFailure>,
    onSuccess: (result: T) => void,
  ) {
    setError(undefined);
    startTransition(async () => {
      // 請求本身失敗（離線、平台的執行時間上限、重新部署後 action 失效）時沒有回傳值。
      const result = await request().catch((): AiFailure => ({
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

  return { run, isPending, error };
}
