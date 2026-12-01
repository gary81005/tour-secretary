import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { getAiRemaining } from '@/data/ai';
import { ImportNewTrip } from './_components/import-new-trip';

// 頁面上的 Server Action 最長執行時間（秒）：AI 解讀可能要一兩分鐘，逾時會再試一次（services/ai/generate.ts）。
export const maxDuration = 300;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('import');
  return { title: t('title') };
}

// 匯入 xlsx 或貼上的文字建立新行程（ADR 0008、ADR 0007 Q5）。檔案在瀏覽器解析，確認後才送到伺服器；
// 按「用 AI 解讀」時，要解讀的內容才送給 AI。
export default function ImportTripPage() {
  const t = useTranslations('import');

  return (
    <div className='flex flex-col gap-6 py-6'>
      <div className='flex flex-col gap-2'>
        <h1 className='text-2xl font-semibold tracking-tight'>{t('title')}</h1>
        <p className='text-sm text-muted-foreground'>{t('description')}</p>
      </div>
      <Suspense fallback={<div className='h-48 animate-pulse rounded-lg bg-muted' />}>
        <ImportSource />
      </Suspense>
    </div>
  );
}

// 今天還能用幾次 AI（沒有金鑰時是 null，不顯示 AI 功能）。
async function ImportSource() {
  return <ImportNewTrip aiRemaining={await getAiRemaining()} />;
}
