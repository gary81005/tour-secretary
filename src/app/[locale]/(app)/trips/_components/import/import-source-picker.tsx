'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { AiQuota } from '@/hooks/use-ai-request';
import type { LoadedFile } from '@/lib/import/loaded-file';
import { PasteTextForm } from './paste-text-form';
import { XlsxFilePicker } from './xlsx-file-picker';

const TABS = ['file', 'text'] as const;
type Tab = (typeof TABS)[number];

// 匯入的來源：選擇 xlsx，或貼上文字（ADR 0007 Q5）。貼上文字要用 AI，沒有金鑰時只有 xlsx。
export function ImportSourcePicker({
  tripId,
  quota,
  onLoad,
}: {
  tripId: string | null;
  quota: AiQuota | null;
  onLoad: (file: LoadedFile) => void;
}) {
  const t = useTranslations('import.source');
  const [tab, setTab] = useState<Tab>('file');

  if (!quota) return <XlsxFilePicker onLoad={onLoad} />;
  return (
    <div className='flex flex-col gap-4'>
      <div role='tablist' aria-label={t('label')} className='flex border-b'>
        {TABS.map((key) => (
          <button
            key={key}
            type='button'
            role='tab'
            id={`import-source-${key}`}
            aria-selected={tab === key}
            aria-controls='import-source-panel'
            onClick={() => setTab(key)}
            className='-mb-px flex-1 border-b-2 border-transparent py-2.5 text-center text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-selected:border-primary aria-selected:text-foreground'
          >
            {t(key)}
          </button>
        ))}
      </div>
      {/* 兩個分頁都保持掛載，切換時不會清掉貼上的文字。 */}
      <div role='tabpanel' id='import-source-panel' aria-labelledby={`import-source-${tab}`}>
        <div hidden={tab !== 'file'}>
          <XlsxFilePicker onLoad={onLoad} />
        </div>
        <div hidden={tab !== 'text'}>
          <PasteTextForm tripId={tripId} quota={quota} onLoad={onLoad} />
        </div>
      </div>
    </div>
  );
}
