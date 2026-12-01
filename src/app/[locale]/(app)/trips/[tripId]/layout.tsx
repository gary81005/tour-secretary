import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { TripDateRange } from '@/components/trip/trip-date-range';
import { getUndoableAdjustmentId } from '@/data/adjustments';
import { getAiRemaining } from '@/data/ai';
import { getUndoableImportId } from '@/data/imports';
import { isTripOwner } from '@/data/members';
import { getOfflineSnapshot } from '@/data/offline';
import { getTrip, getTripDays } from '@/data/trips';
import { keepsOfflineSnapshot } from '@/lib/offline/snapshot';
import { resolveTimezone } from '@/lib/trip/timezones';
import { getTripPhase } from '@/lib/trip/trip-phase';
import { OfflineSnapshotSaver } from './_components/offline-snapshot-saver';
import { TripMenu } from './_components/trip-menu';
import { TripTabs } from './_components/trip-tabs';

type Params = LayoutProps<'/[locale]/trips/[tripId]'>['params'];

// 行程底下所有頁面的 Server Action 最長執行時間（秒，頁面會繼承 layout 的設定）：
// AI 提案與 AI 解讀可能要一兩分鐘，逾時會再試一次（services/ai/generate.ts）。
export const maxDuration = 300;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const trip = await getTrip((await params).tripId);
  return { title: trip?.name };
}

// 行程頁共用的頁首：名稱、日期、「⋯」選單，以及「行程、住宿、提醒、限制」四個分頁（ADR 0004 Q10）。
export default function TripLayout({ children, params }: { children: ReactNode; params: Params }) {
  return (
    <div className='flex flex-col'>
      <Suspense fallback={<div className='h-28 animate-pulse' aria-hidden='true' />}>
        <TripHeader params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function TripHeader({ params }: { params: Params }) {
  const { tripId } = await params;
  const [trip, days, isOwner, undoableImportId, undoableAdjustmentId, aiRemaining] =
    await Promise.all([
      getTrip(tripId),
      getTripDays(tripId),
      isTripOwner(tripId),
      // 復原上次匯入只有主辦人能做（ADR 0005「M5 旅伴與權限」），旅伴不用查。
      isTripOwner(tripId).then((owner) => (owner ? getUndoableImportId(tripId) : null)),
      getUndoableAdjustmentId(tripId),
      getAiRemaining(),
    ]);
  if (!trip) notFound();

  // cacheComponents：讀過請求資料之後才能取目前時間。
  const now = new Date();
  const daysInZone = days.map((day) => ({
    date: day.date,
    timezone: resolveTimezone(day, trip.default_timezone),
  }));
  const savesOffline = keepsOfflineSnapshot(daysInZone, now);
  // 已經結束的行程沒有可以調整的天，不顯示「請 AI 調整行程」。
  const isPast = getTripPhase(daysInZone, now) === 'past';

  return (
    <div className='flex flex-col gap-3 pt-5'>
      <div className='flex items-start justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight break-words'>{trip.name}</h1>
          <p className='text-sm text-muted-foreground'>
            <TripDateRange startDate={trip.start_date} endDate={trip.end_date} />
          </p>
        </div>
        <TripMenu
          trip={trip}
          days={days.map((day) => ({ id: day.id, date: day.date }))}
          isOwner={isOwner}
          undoableImportId={undoableImportId}
          undoableAdjustmentId={undoableAdjustmentId}
          aiRemaining={isPast ? null : aiRemaining}
        />
      </div>
      <TripTabs tripId={trip.id} />
      {/* 進行中或 7 天內出發：存一份離線快照到這支手機（ADR 0010 Q11），不擋頁首顯示。 */}
      {savesOffline && (
        <Suspense fallback={null}>
          <TripOfflineSnapshot tripId={trip.id} />
        </Suspense>
      )}
    </div>
  );
}

async function TripOfflineSnapshot({ tripId }: { tripId: string }) {
  const snapshot = await getOfflineSnapshot(tripId);
  return snapshot && <OfflineSnapshotSaver snapshot={snapshot} />;
}
