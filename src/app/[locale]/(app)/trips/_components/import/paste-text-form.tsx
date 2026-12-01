'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import { interpretImportWithAi } from '@/actions/ai-import';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useAiRequest, type AiQuota } from '@/hooks/use-ai-request';
import { useOnline } from '@/hooks/use-online';
import { MAX_AI_SOURCE_LENGTH } from '@/lib/import/ai-source';
import { loadedText, type LoadedFile } from '@/lib/import/loaded-file';
import { AiUsageNote } from '../ai-usage-note';

// 「貼上文字」分頁（ADR 0007 Q5）：LINE、Notion、網頁複製的行程一律交給 AI，
// 解讀出的資料進到和 xlsx 相同的預覽。
export function PasteTextForm({
  tripId,
  quota,
  onLoad,
}: {
  tripId: string | null;
  quota: AiQuota;
  onLoad: (file: LoadedFile) => void;
}) {
  const t = useTranslations();
  const id = useId();
  const online = useOnline();
  const [text, setText] = useState('');
  const { run, isPending, error } = useAiRequest(quota);
  const length = text.trim().length;
  const tooLong = length > MAX_AI_SOURCE_LENGTH;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (length === 0 || tooLong) return;
    run(
      () => interpretImportWithAi({ tripId, source: 'text', content: text, schedule: null }),
      (result) => onLoad(loadedText(result.draft, result.dropped)),
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className='flex flex-col gap-4'>
      <Field data-invalid={tooLong}>
        <FieldLabel htmlFor={`${id}-text`}>{t('import.paste.label')}</FieldLabel>
        <Textarea
          id={`${id}-text`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('import.paste.placeholder')}
          rows={10}
          disabled={isPending}
          aria-invalid={tooLong}
          aria-describedby={`${id}-count`}
          className='max-h-[60vh] min-h-48 text-base'
        />
        <FieldDescription id={`${id}-count`} className='flex justify-between gap-3'>
          <span>{t('import.paste.description')}</span>
          <span className='shrink-0 tabular-nums'>
            {t('import.paste.count', { count: length, max: MAX_AI_SOURCE_LENGTH })}
          </span>
        </FieldDescription>
      </Field>
      <FormError>{tooLong && t('import.paste.tooLong', { max: MAX_AI_SOURCE_LENGTH })}</FormError>
      <div className='flex flex-col gap-2'>
        <Button
          type='submit'
          size='lg'
          className='w-fit'
          disabled={isPending || !online || quota.remaining === 0 || length === 0 || tooLong}
          aria-busy={isPending}
          aria-describedby={`${id}-note`}
        >
          {isPending ? t('import.ai.interpreting') : t('import.ai.interpret')}
        </Button>
        <AiUsageNote
          id={`${id}-note`}
          sentContent='text'
          remaining={quota.remaining}
          online={online}
        />
        <FormError>{error && t(`errors.${error}`)}</FormError>
      </div>
    </form>
  );
}
