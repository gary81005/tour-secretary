'use client';

import { SparklesIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { interpretImportWithAi } from '@/actions/ai-import';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { useAiRequest, type AiQuota } from '@/hooks/use-ai-request';
import { useOnline } from '@/hooks/use-online';
import type { AiDraft } from '@/lib/import/ai-draft';
import { MAX_AI_SOURCE_LENGTH, scheduleSummary, type AiSource } from '@/lib/import/ai-source';
import type { AiResultSummary } from '@/lib/import/loaded-file';
import type { ImportDraft } from '@/lib/import/types';
import { AiUsageNote } from '../ai-usage-note';

// 預覽頂端的「用 AI 解讀」（ADR 0007 Q5、Q6）：範本解析不了的內容，按了才送給 AI。
// leftover 只補住宿、提醒事項、備案、旅伴限制；whole 是整份檔案都交給 AI。
export function AiInterpretPanel({
  source,
  draft,
  tripId,
  quota,
  onInterpreted,
}: {
  source: AiSource;
  // 範本解析的結果；leftover 時把天與項目一併送出，讓 AI 推斷年份、掛備案。
  draft: ImportDraft;
  tripId: string | null;
  quota: AiQuota;
  onInterpreted: (ai: AiDraft, dropped: number) => void;
}) {
  const t = useTranslations();
  const id = useId();
  const online = useOnline();
  const { run, isPending, error } = useAiRequest(quota);
  const tooLong = source.text.length > MAX_AI_SOURCE_LENGTH;
  const isLeftover = source.scope === 'leftover';

  function handleClick() {
    run(
      () =>
        interpretImportWithAi({
          tripId,
          source: isLeftover ? 'leftover' : 'file',
          content: source.text,
          schedule: isLeftover ? scheduleSummary(draft) : null,
        }),
      (result) => onInterpreted(result.draft, result.dropped),
    );
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className='flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4'
    >
      <div className='flex flex-col gap-1'>
        <h2 id={`${id}-title`} className='flex items-center gap-2 font-semibold'>
          <SparklesIcon className='size-4 shrink-0 text-primary' aria-hidden='true' />
          {isLeftover
            ? t('import.ai.leftoverTitle', { count: source.blocks })
            : t('import.ai.wholeTitle')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {t(isLeftover ? 'import.ai.leftoverDescription' : 'import.ai.wholeDescription')}
        </p>
      </div>
      {tooLong ? (
        <FormError>{t('import.ai.tooLong', { max: MAX_AI_SOURCE_LENGTH })}</FormError>
      ) : (
        <>
          <Button
            type='button'
            className='w-fit'
            onClick={handleClick}
            disabled={isPending || !online || quota.remaining === 0}
            aria-busy={isPending}
            aria-describedby={`${id}-note`}
          >
            {isPending
              ? t('import.ai.interpreting')
              : t(isLeftover ? 'import.ai.interpret' : 'import.ai.interpretWhole')}
          </Button>
          <AiUsageNote
            id={`${id}-note`}
            sentContent='file'
            remaining={quota.remaining}
            online={online}
          />
          <FormError>{error && t(`errors.${error}`)}</FormError>
        </>
      )}
    </section>
  );
}

// AI 解讀之後：解讀出幾筆、幾筆格式不對沒有放進預覽。
export function AiResultNote({ result }: { result: AiResultSummary }) {
  const t = useTranslations('import.ai');

  return (
    <p
      role='status'
      className='flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm'
    >
      <SparklesIcon className='mt-0.5 size-4 shrink-0 text-primary' aria-hidden='true' />
      <span>
        {result.added > 0 ? t('done', { count: result.added }) : t('nothingFound')}
        {result.dropped > 0 && t('dropped', { count: result.dropped })}
      </span>
    </p>
  );
}
