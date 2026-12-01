'use client';

import {
  CalendarClockIcon,
  CalendarSyncIcon,
  CalendarRangeIcon,
  EllipsisVerticalIcon,
  FileSpreadsheetIcon,
  PencilIcon,
  SparklesIcon,
  Trash2Icon,
  Undo2Icon,
  UsersIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { undoAdjustment } from '@/actions/adjustments';
import { undoImport } from '@/actions/imports';
import { moveTripToTrash, restoreTrip } from '@/actions/trips';
import { ResponsiveDialog, ResponsiveDialogContent } from '@/components/responsive-dialog';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Link, useRouter } from '@/i18n/navigation';
import type { ActionResult } from '@/lib/form';
import { AiAdjustPanel } from './adjust/ai-adjust-panel';
import {
  ChangeDatesDialog,
  EditTripDialog,
  ShiftTripDialog,
  type TripSettings,
} from './trip-settings-dialogs';

type Props = {
  trip: TripSettings;
  days: { id: string; date: string }[];
  // 只有主辦人能做的項目（平移、改起訖日、復原上次匯入、移到垃圾桶）對旅伴隱藏（ADR 0005 Q11）。
  isOwner: boolean;
  // 還能復原的上次匯入（getUndoableImportId），沒有時不顯示「復原上次匯入」。
  undoableImportId: string | null;
  // 還能復原的上次調整（getUndoableAdjustmentId），所有旅伴都能復原（ADR 0009「M6 細節」）。
  undoableAdjustmentId: string | null;
  // 今天還能用幾次 AI；沒有金鑰或行程已經結束時是 null，不顯示「請 AI 調整行程」（ADR 0007 Q12）。
  aiRemaining: number | null;
};

type DialogName = 'edit' | 'shift' | 'dates' | 'undoImport' | 'undoAdjustment' | 'ai';

// 行程右上角的「⋯」選單（ADR 0004 Q26-3）：編輯行程、整趟平移、修改起訖日、請 AI 調整行程（ADR 0007 Q12）、
// 旅伴、匯入 xlsx、復原上次匯入（ADR 0008 Q15）、復原上次調整（ADR 0009）、移到垃圾桶。
export function TripMenu({
  trip,
  days,
  isOwner,
  undoableImportId,
  undoableAdjustmentId,
  aiRemaining,
}: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<DialogName | null>(null);
  // 每次打開都換 key，對話框裡的表單（錯誤訊息、改到一半的值）重新開始；關閉時保留內容讓動畫跑完。
  const [dialogKey, setDialogKey] = useState(0);

  function openDialog(name: DialogName) {
    setDialogKey((key) => key + 1);
    setDialog(name);
  }

  function closeDialog(open: boolean) {
    if (!open) setDialog(null);
  }

  // AI 的調整套用後：提示框可以復原這次調整（和「回報狀況」的工具相同）。
  function announceAdjustment(adjustmentId: string, message: string) {
    setDialog(null);
    toast.success(message, {
      action: {
        label: t('trips.editor.undo'),
        onClick: async () => {
          const undone = await undoAdjustment(adjustmentId).catch((): ActionResult => ({
            ok: false,
            error: 'unknown',
          }));
          if (!undone.ok) toast.error(t(`errors.${undone.error}`));
        },
      },
    });
  }

  function moveToTrash() {
    startTransition(async () => {
      const result = await moveTripToTrash(trip.id);
      if (!result.ok) {
        toast.error(t(`errors.${result.error}`));
        return;
      }
      toast.success(t('trips.trip.movedToTrash', { name: trip.name }), {
        action: {
          label: t('trips.trip.undo'),
          onClick: async () => {
            const restored = await restoreTrip(trip.id);
            if (!restored.ok) toast.error(t(`errors.${restored.error}`));
          },
        },
      });
      router.replace('/');
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t('trips.trip.menu')}
          className={buttonVariants({ variant: 'ghost', size: 'icon-lg' })}
          disabled={isPending}
        >
          <EllipsisVerticalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-48'>
          <DropdownMenuItem onClick={() => openDialog('edit')}>
            <PencilIcon />
            {t('trips.trip.edit')}
          </DropdownMenuItem>
          {isOwner && (
            <>
              <DropdownMenuItem onClick={() => openDialog('shift')}>
                <CalendarClockIcon />
                {t('trips.trip.shift')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openDialog('dates')}>
                <CalendarRangeIcon />
                {t('trips.trip.changeDates')}
              </DropdownMenuItem>
            </>
          )}
          {aiRemaining !== null && (
            <DropdownMenuItem onClick={() => openDialog('ai')}>
              <SparklesIcon />
              {t('trips.adjust.ai.menu')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href={`/trips/${trip.id}/members`} />}>
            <UsersIcon />
            {t('trips.trip.members')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => router.push(`/trips/${trip.id}/import`)}>
            <FileSpreadsheetIcon />
            {t('import.entry')}
          </DropdownMenuItem>
          {undoableImportId && (
            <DropdownMenuItem onClick={() => openDialog('undoImport')}>
              <Undo2Icon />
              {t('import.undo.menu')}
            </DropdownMenuItem>
          )}
          {undoableAdjustmentId && (
            <DropdownMenuItem onClick={() => openDialog('undoAdjustment')}>
              <CalendarSyncIcon />
              {t('trips.adjust.undoMenu')}
            </DropdownMenuItem>
          )}
          {isOwner && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant='destructive' onClick={moveToTrash}>
                <Trash2Icon />
                {t('trips.trip.moveToTrash')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <EditTripDialog
        key={`edit-trip-${dialogKey}`}
        trip={trip}
        open={dialog === 'edit'}
        onOpenChange={closeDialog}
      />
      {isOwner && (
        <>
          <ShiftTripDialog
            key={`shift-trip-${dialogKey}`}
            trip={trip}
            open={dialog === 'shift'}
            onOpenChange={closeDialog}
          />
          <ChangeDatesDialog
            key={`change-dates-${dialogKey}`}
            trip={trip}
            days={days}
            open={dialog === 'dates'}
            onOpenChange={closeDialog}
          />
        </>
      )}
      {undoableImportId && (
        <UndoImportDialog
          importId={undoableImportId}
          open={dialog === 'undoImport'}
          onOpenChange={closeDialog}
        />
      )}
      {aiRemaining !== null && (
        <ResponsiveDialog open={dialog === 'ai'} onOpenChange={closeDialog}>
          <ResponsiveDialogContent className='h-auto max-h-[92dvh]'>
            <AiAdjustPanel
              key={`ai-${dialogKey}`}
              tripId={trip.id}
              currentItem={null}
              initialRemaining={aiRemaining}
              onApplied={announceAdjustment}
            />
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      )}
      {undoableAdjustmentId && (
        <UndoAdjustmentDialog
          adjustmentId={undoableAdjustmentId}
          open={dialog === 'undoAdjustment'}
          onOpenChange={closeDialog}
        />
      )}
    </>
  );
}

// 復原上次調整：時間改回原值、取消跳過、刪掉新增的備案項目。調整後又手動改過的內容也會一起還原，所以先確認。
function UndoAdjustmentDialog({
  adjustmentId,
  open,
  onOpenChange,
}: {
  adjustmentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations();
  const [isPending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await undoAdjustment(adjustmentId).catch((): ActionResult => ({
        ok: false,
        error: 'unknown',
      }));
      onOpenChange(false);
      if (result.ok) toast.success(t('trips.adjust.undoDone'));
      else toast.error(t(`errors.${result.error}`));
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('trips.adjust.undoTitle')}</DialogTitle>
          <DialogDescription>{t('trips.adjust.undoDescription')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button type='button' variant='outline' />}>
            {t('trips.editor.cancel')}
          </DialogClose>
          <Button type='button' onClick={confirm} disabled={isPending} aria-busy={isPending}>
            {t('trips.adjust.undoConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// 復原上次匯入：刪除這次新增的資料、還原被覆蓋的資料，影響範圍大，所以先確認。
function UndoImportDialog({
  importId,
  open,
  onOpenChange,
}: {
  importId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations();
  const [isPending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      const result = await undoImport(importId).catch((): ActionResult => ({
        ok: false,
        error: 'unknown',
      }));
      onOpenChange(false);
      if (result.ok) toast.success(t('import.undo.done'));
      else toast.error(t(`errors.${result.error}`));
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('import.undo.title')}</DialogTitle>
          <DialogDescription>{t('import.undo.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button type='button' variant='outline' />}>
            {t('import.cancel')}
          </DialogClose>
          <Button type='button' onClick={confirm} disabled={isPending} aria-busy={isPending}>
            {t('import.undo.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
