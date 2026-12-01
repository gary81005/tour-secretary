'use client';

import { WifiOffIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';

// AI 按鈕下方的說明（ADR 0007 Q2、Q4、Q5）：什麼內容會送給 Anthropic、今天還能用幾次；
// 離線時改成「需要網路」，次數用完時改成用完的訊息。AI 匯入與 AI 提案共用。
export function AiUsageNote({
  id,
  sentContent,
  remaining,
  online,
}: {
  id: string;
  // 送出的是什麼：xlsx 的內容、貼上的文字，或今天到行程結束的行程。
  sentContent: 'file' | 'text' | 'trip';
  remaining: number;
  online: boolean;
}) {
  const t = useTranslations();

  if (!online) {
    return (
      <p id={id} className='flex items-center gap-1.5 text-sm text-muted-foreground'>
        <WifiOffIcon className='size-4 shrink-0' aria-hidden='true' />
        {t('ai.offline')}
      </p>
    );
  }
  return (
    <p id={id} className='text-sm text-muted-foreground'>
      {t(`ai.sentContent.${sentContent}`)}
      {remaining > 0 ? t('ai.remaining', { count: remaining }) : t('errors.aiQuotaExceeded')}
    </p>
  );
}
