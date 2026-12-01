'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { importNewTrip, type ImportTripResult } from '@/actions/imports';
import { TripDateRange } from '@/components/trip/trip-date-range';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { AiQuota } from '@/hooks/use-ai-request';
import { useFormSubmit } from '@/hooks/use-form-submit';
import { useRouter } from '@/i18n/navigation';
import { formString } from '@/lib/form';
import type { AiDraft } from '@/lib/import/ai-draft';
import { withAiDraft, type LoadedFile } from '@/lib/import/loaded-file';
import { planImport, type ImportTarget } from '@/lib/import/plan';
import { buildImportPayload, importBlockers, initialSelection } from '@/lib/import/selection';
import { DEFAULT_TIMEZONE } from '@/lib/trip/timezones';
import { countDays } from '@/lib/trip/trip-dates';
import { AiInterpretPanel, AiResultNote } from '../../_components/import/ai-interpret-panel';
import { ImportFileBar } from '../../_components/import/import-file-bar';
import { ImportFooter } from '../../_components/import/import-footer';
import { ImportIssues } from '../../_components/import/import-issues';
import { ImportPreview } from '../../_components/import/import-preview';
import { ImportSourcePicker } from '../../_components/import/import-source-picker';
import { TimezoneField } from '../../_components/timezone-field';

const NEW_TRIP: ImportTarget = { mode: 'new' };

// 匯入成新行程：選檔案或貼上文字 → 預覽（名稱、時區、勾選與修改）→ 確認後進到行程第 1 天。
// aiRemaining：今天還能用幾次 AI；沒有金鑰時是 null，不顯示 AI 功能（ADR 0007 Q4）。
export function ImportNewTrip({ aiRemaining }: { aiRemaining: number | null }) {
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [remaining, setRemaining] = useState(aiRemaining);
  const quota: AiQuota | null =
    remaining === null ? null : { remaining, onRemainingChange: setRemaining };

  if (!file) return <ImportSourcePicker tripId={null} quota={quota} onLoad={setFile} />;
  return (
    // AI 解讀後重新開始勾選：新加入的資料要依預設值勾選。
    <NewTripPreview
      key={file.aiResult ? 'ai' : 'file'}
      file={file}
      quota={quota}
      onAiDraft={(ai, dropped) => setFile(withAiDraft(file, ai, dropped))}
      onReset={() => setFile(null)}
    />
  );
}

function NewTripPreview({
  file,
  quota,
  onAiDraft,
  onReset,
}: {
  file: LoadedFile;
  quota: AiQuota | null;
  onAiDraft: (ai: AiDraft, dropped: number) => void;
  onReset: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const { draft } = file;
  const plan = planImport(draft, NEW_TRIP);
  const [selection, setSelection] = useState(() => initialSelection(plan));
  const blockers = importBlockers(draft, plan, selection);

  const { result, isPending, handleSubmit } = useFormSubmit(
    // 請求本身失敗（離線、超過請求上限、重新部署後 action 失效）時不會有回傳值，當成一般錯誤顯示。
    (formData) =>
      importNewTrip(
        { name: formString(formData, 'name'), timezone: formString(formData, 'timezone') },
        buildImportPayload(draft, plan, selection),
      ).catch((): ImportTripResult => ({ ok: false, error: 'unknown' })),
    (success) => {
      if (success.ok) router.push(`/trips/${success.tripId}`);
    },
  );
  const failure = result && !result.ok ? result : null;
  const nameError = failure?.fieldErrors?.name;
  const timezoneError = failure?.fieldErrors?.timezone;

  return (
    <form onSubmit={handleSubmit} noValidate className='flex flex-col gap-8'>
      <ImportFileBar fileName={file.fileName} onReset={onReset} disabled={isPending} />

      {file.aiSource && quota && (
        <AiInterpretPanel
          source={file.aiSource}
          draft={draft}
          tripId={null}
          quota={quota}
          onInterpreted={onAiDraft}
        />
      )}
      {file.aiResult && <AiResultNote result={file.aiResult} />}

      <ImportIssues issues={draft.issues} />

      <section className='flex flex-col gap-5'>
        <div className='flex flex-col gap-1'>
          <h2 className='text-lg font-semibold'>{t('import.preview.settings')}</h2>
          {plan.range && (
            <p className='text-sm text-muted-foreground'>
              <TripDateRange startDate={plan.range.startDate} endDate={plan.range.endDate} />
              {'・'}
              {t('import.preview.dayCount', {
                count: countDays(plan.range.startDate, plan.range.endDate),
              })}
            </p>
          )}
        </div>
        <Field data-invalid={!!nameError}>
          <FieldLabel htmlFor='name'>{t('import.preview.nameLabel')}</FieldLabel>
          <Input
            id='name'
            name='name'
            defaultValue={file.tripName}
            maxLength={100}
            required
            className='h-11 text-base'
            aria-invalid={!!nameError}
            aria-describedby={nameError ? 'name-error' : undefined}
          />
          {nameError && <FieldError id='name-error'>{t(`validation.${nameError}`)}</FieldError>}
        </Field>
        <Field data-invalid={!!timezoneError}>
          <FieldLabel htmlFor='timezone'>{t('import.preview.timezoneLabel')}</FieldLabel>
          <TimezoneField
            id='timezone'
            name='timezone'
            defaultValue={DEFAULT_TIMEZONE}
            invalid={!!timezoneError}
            describedBy={timezoneError ? 'timezone-error' : 'timezone-description'}
          />
          {timezoneError ? (
            <FieldError id='timezone-error'>{t(`validation.${timezoneError}`)}</FieldError>
          ) : (
            <FieldDescription id='timezone-description'>
              {t('import.preview.timezoneDescription')}
            </FieldDescription>
          )}
        </Field>
      </section>

      <ImportPreview
        draft={draft}
        target={NEW_TRIP}
        plan={plan}
        selection={selection}
        onSelectionChange={setSelection}
      />

      <ImportFooter
        blockers={blockers}
        error={failure?.error}
        cancelHref='/'
        submitLabel={t('import.submit')}
        isPending={isPending}
      />
    </form>
  );
}
