'use client';

import { SparklesIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { applyAdjustment, type ApplyAdjustmentResult } from '@/actions/adjustments';
import { proposeAdjustmentWithAi, type AiAdjustmentResult } from '@/actions/ai-adjustment';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useAiRequest } from '@/hooks/use-ai-request';
import { useOnline } from '@/hooks/use-online';
import type { ActionErrorKey } from '@/lib/form';
import { MAX_COMMENT_LENGTH, MAX_EVENT_LENGTH } from '@/lib/trip/ai-adjustment';
import { AiUsageNote } from '../../../_components/ai-usage-note';
import { EditorFormShell } from '../editor-form-shell';
import { PlanPreview } from './plan-preview';

type Proposal = Extract<AiAdjustmentResult, { ok: true }>;

type Props = {
  tripId: string;
  // 「回報狀況」的「請 AI 提案」：預先帶入「現在」的項目。行程選單的「請 AI 調整行程」是 null。
  currentItem: { id: string; title: string } | null;
  // 打開面板時今天還能用幾次；面板每次打開都重新掛載。
  initialRemaining: number;
  onApplied: (adjustmentId: string, message: string) => void;
};

// 臨時事件的 AI 提案（ADR 0007 Q12–Q14）：輸入一句話描述發生什麼事 → AI 產生調整方案與說明 →
// 預覽變動，「套用」或「重新提案（可以補一句意見）」。不做來回對話（M8）。
// 套用、復原沿用 M6（apply_trip_adjustment／undo_trip_adjustment）。
export function AiAdjustPanel({ tripId, currentItem, initialRemaining, onApplied }: Props) {
  const t = useTranslations();
  const id = useId();
  const online = useOnline();
  const [remaining, setRemaining] = useState(initialRemaining);
  const {
    run,
    isPending: isThinking,
    error: aiError,
  } = useAiRequest({
    remaining,
    onRemainingChange: setRemaining,
  });
  const [isApplying, startApplying] = useTransition();
  const [applyError, setApplyError] = useState<ActionErrorKey>();
  const [event, setEvent] = useState('');
  const [comment, setComment] = useState('');
  const [result, setResult] = useState<Proposal | null>(null);
  const [editing, setEditing] = useState(true);

  const eventLength = event.trim().length;
  const canAsk = online && remaining > 0 && !isThinking && !isApplying;
  const title = t(currentItem ? 'trips.adjust.ai.reportTitle' : 'trips.adjust.ai.title');
  const proposal = editing ? null : result?.proposal;

  function propose(previous: Proposal | null) {
    setApplyError(undefined);
    run(
      () =>
        proposeAdjustmentWithAi({
          tripId,
          event,
          currentItemId: currentItem?.id ?? null,
          previous: previous && {
            proposal: previous.previous,
            comment: comment.trim() || null,
          },
        }),
      (next) => {
        setResult(next);
        setComment('');
        setEditing(false);
      },
    );
  }

  function handleSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (!proposal) {
      if (canAsk && eventLength > 0 && eventLength <= MAX_EVENT_LENGTH) propose(null);
      return;
    }
    const { plan } = proposal;
    if (!plan) return;
    setApplyError(undefined);
    startApplying(async () => {
      const applied = await applyAdjustment(tripId, plan).catch((): ApplyAdjustmentResult => ({
        ok: false,
        error: 'unknown',
      }));
      if (applied.ok) onApplied(applied.adjustmentId, t('trips.adjust.ai.applied'));
      else setApplyError(applied.error);
    });
  }

  const usageNote = (
    <AiUsageNote id={`${id}-usage`} sentContent='trip' remaining={remaining} online={online} />
  );

  if (!proposal) {
    return (
      <EditorFormShell
        title={title}
        onSubmit={handleSubmit}
        isSaving={isThinking}
        submitLabel={isThinking ? t('trips.adjust.ai.thinking') : t('trips.adjust.ai.submit')}
        submitDisabled={!canAsk || eventLength === 0 || eventLength > MAX_EVENT_LENGTH}
        error={<FormError>{aiError && t(`errors.${aiError}`)}</FormError>}
      >
        {currentItem && (
          <p className='text-sm text-muted-foreground'>
            {t('trips.adjust.ai.current', { title: currentItem.title })}
          </p>
        )}
        <Field data-invalid={eventLength > MAX_EVENT_LENGTH}>
          <FieldLabel htmlFor={`${id}-event`}>{t('trips.adjust.ai.eventLabel')}</FieldLabel>
          <Textarea
            id={`${id}-event`}
            value={event}
            onChange={(changeEvent) => setEvent(changeEvent.target.value)}
            placeholder={t(
              currentItem
                ? 'trips.adjust.ai.eventPlaceholderReport'
                : 'trips.adjust.ai.eventPlaceholder',
            )}
            rows={3}
            disabled={isThinking}
            aria-invalid={eventLength > MAX_EVENT_LENGTH}
            aria-describedby={`${id}-event-count ${id}-usage`}
            className='text-base'
          />
          <FieldDescription id={`${id}-event-count`} className='text-right tabular-nums'>
            {t('trips.adjust.ai.count', { count: eventLength, max: MAX_EVENT_LENGTH })}
          </FieldDescription>
        </Field>
        <div className='flex flex-col gap-1'>
          <p className='text-sm text-muted-foreground'>{t('trips.adjust.ai.hoursNote')}</p>
          {usageNote}
        </div>
      </EditorFormShell>
    );
  }

  return (
    <EditorFormShell
      title={title}
      onSubmit={handleSubmit}
      isSaving={isApplying}
      submitLabel={t('trips.adjust.apply')}
      submitDisabled={!proposal.plan || isThinking}
      error={<FormError>{applyError && t(`errors.${applyError}`)}</FormError>}
    >
      <section
        aria-labelledby={`${id}-explanation`}
        className='flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3'
      >
        <h3
          id={`${id}-explanation`}
          className='flex items-center gap-1.5 text-sm font-medium text-primary'
        >
          <SparklesIcon className='size-4' aria-hidden='true' />
          {t('trips.adjust.ai.explanationTitle')}
        </h3>
        <p className='text-sm break-words whitespace-pre-line'>{proposal.explanation}</p>
      </section>

      {proposal.changes.length > 0 ? (
        <PlanPreview changes={proposal.changes} />
      ) : (
        <p className='text-sm text-muted-foreground'>{t('trips.adjust.ai.noChanges')}</p>
      )}
      {proposal.dropped > 0 && (
        <p className='text-sm text-muted-foreground'>
          {t('trips.adjust.ai.dropped', { count: proposal.dropped })}
        </p>
      )}
      {proposal.plan && (
        <p className='text-sm text-muted-foreground'>{t('trips.adjust.ai.hoursNote')}</p>
      )}

      <div className='flex flex-col gap-3 border-t pt-4'>
        <Field data-invalid={comment.trim().length > MAX_COMMENT_LENGTH}>
          <FieldLabel htmlFor={`${id}-comment`}>{t('trips.adjust.ai.commentLabel')}</FieldLabel>
          <Textarea
            id={`${id}-comment`}
            value={comment}
            onChange={(changeEvent) => setComment(changeEvent.target.value)}
            placeholder={t('trips.adjust.ai.commentPlaceholder')}
            rows={2}
            maxLength={MAX_COMMENT_LENGTH}
            disabled={isThinking}
            aria-describedby={`${id}-usage`}
            className='text-base'
          />
        </Field>
        <div className='flex flex-wrap gap-2'>
          <Button
            type='button'
            variant='outline'
            onClick={() => result && propose(result)}
            disabled={!canAsk}
            aria-busy={isThinking}
          >
            {isThinking ? t('trips.adjust.ai.thinking') : t('trips.adjust.ai.regenerate')}
          </Button>
          <Button
            type='button'
            variant='ghost'
            onClick={() => setEditing(true)}
            disabled={isThinking || isApplying}
          >
            {t('trips.adjust.ai.editEvent')}
          </Button>
        </div>
        {usageNote}
        <FormError>{aiError && t(`errors.${aiError}`)}</FormError>
      </div>
    </EditorFormShell>
  );
}
