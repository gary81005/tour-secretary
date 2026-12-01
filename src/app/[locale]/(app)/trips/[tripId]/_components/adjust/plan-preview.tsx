'use client';

import { ArrowRightIcon } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import type { AdjustmentChange, ChangeTime } from '@/lib/trip/adjustments';
import { localDateToUtc } from '@/lib/trip/trip-dates';

// 調整方案的預覽（ADR 0009 Q11）：只列出有變動的項目。
// 改時間「淺草寺 10:00 → 10:30」、跳過的加刪除線與「沒去」、新增的標「備案」或「新增」、
// 移到別天「松島 3/12 上午 → 3/13 14:00」。AI 提案跨好幾天，每一列前面標日期。
export function PlanPreview({ changes }: { changes: AdjustmentChange[] }) {
  const t = useTranslations('trips.adjust');

  return (
    <section className='flex flex-col gap-2' aria-labelledby='plan-preview-heading'>
      <h3 id='plan-preview-heading' className='text-sm font-medium text-muted-foreground'>
        {t('previewTitle')}
      </h3>
      <ul className='flex flex-col divide-y rounded-lg border'>
        {changes.map((change, index) => (
          <li key={index} className='flex flex-wrap items-baseline gap-x-2 gap-y-1 p-3'>
            <ChangeRow change={change} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function useChangeFormat() {
  const t = useTranslations('trips');
  const format = useFormatter();
  const shortDate = (date: string) =>
    format.dateTime(localDateToUtc(date), {
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      timeZone: 'UTC',
    });
  const time = ({ start, end, slot }: ChangeTime) =>
    start ? (end ? `${start}–${end}` : start) : t(`timeSlots.${slot}`);
  return { shortDate, time };
}

function DateLabel({ date }: { date: string | null }) {
  const { shortDate } = useChangeFormat();
  if (!date) return null;
  return <span className='w-full text-xs text-muted-foreground'>{shortDate(date)}</span>;
}

function ChangeRow({ change }: { change: AdjustmentChange }) {
  const t = useTranslations('trips');
  const { shortDate, time } = useChangeFormat();

  switch (change.kind) {
    case 'time':
      return (
        <>
          <DateLabel date={change.date} />
          <span className='min-w-0 flex-1 font-medium break-words'>{change.title}</span>
          <span className='flex items-center gap-1 text-sm tabular-nums'>
            <span className='text-muted-foreground'>{time(change.from)}</span>
            <ArrowRightIcon
              className='size-3.5 text-muted-foreground'
              aria-label={t('adjust.to')}
            />
            <span className='font-medium text-primary'>{time(change.to)}</span>
          </span>
        </>
      );
    case 'skip':
      return (
        <>
          <DateLabel date={change.date} />
          <span className='min-w-0 flex-1 break-words text-muted-foreground line-through'>
            {change.title}
          </span>
          <Badge variant='outline'>{t('item.skipped')}</Badge>
        </>
      );
    case 'add':
      return (
        <>
          <DateLabel date={change.date} />
          <span className='min-w-0 flex-1 font-medium break-words'>{change.title}</span>
          <span className='text-sm text-muted-foreground tabular-nums'>{time(change.time)}</span>
          <Badge variant='secondary'>
            {change.fallback ? t('item.fallbackItem') : t('adjust.added')}
          </Badge>
        </>
      );
    case 'move':
      return (
        <>
          <span className='min-w-0 flex-1 font-medium break-words'>{change.title}</span>
          <span className='flex flex-wrap items-center gap-1 text-sm tabular-nums'>
            <span className='text-muted-foreground'>
              {change.from.date && `${shortDate(change.from.date)} `}
              {time(change.from)}
            </span>
            <ArrowRightIcon
              className='size-3.5 text-muted-foreground'
              aria-label={t('adjust.to')}
            />
            <span className='font-medium text-primary'>
              {change.to.date && `${shortDate(change.to.date)} `}
              {time(change.to)}
            </span>
          </span>
        </>
      );
  }
}
