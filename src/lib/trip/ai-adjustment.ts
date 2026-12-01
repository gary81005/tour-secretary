import { z } from 'zod';
import {
  CATEGORY_LABELS,
  CONSTRAINT_KIND_LABELS,
  STAY_STATUS_LABELS,
  TIME_SLOT_LABELS,
} from '@/lib/import/vocabulary';
import type { OfflineSnapshot } from '@/lib/offline/snapshot';
import {
  describePlan,
  isPending,
  type AdjustableItem,
  type AdjustmentChange,
  type AdjustmentOp,
  type AdjustmentPlan,
} from './adjustments';
import { ITEM_CATEGORIES } from './enums';
import type { ItemView } from './item-view';
import { sortItems } from './item-order';
import { TIME_SLOTS, timeSlotForTime, toHourMinute, type TimeSlot } from './time-slot';
import { localDate, localTime, resolveTimezone } from './timezones';

// 臨時事件的 AI 提案（ADR 0007 Q12–Q14）：給 AI 的行程內容、AI 的輸出格式，
// 以及把輸出轉成調整方案（ADR 0009），沿用 M6 的預覽、套用與復原。
//
// - 只給我們自己存的資料（行程快照，lib/offline/snapshot.ts），不給 Google 的資料；地點只給名稱。
// - AI 只能改今天到行程結束（每一天依自己的時區判斷「今天」）。這裡轉換時檢查，不合規則的操作丟掉並計數。
// - 項目用 id 的前 8 碼當代號：重新提案時代號不變，AI 看得懂上一次的提案。

// 使用者描述發生什麼事、重新提案時補的意見，各自的字數上限。
export const MAX_EVENT_LENGTH = 500;
export const MAX_COMMENT_LENGTH = 500;

// ---------------------------------------------------------------------------
// AI 的輸出格式（結構化輸出）。和匯入一樣刻意寬鬆，時間格式在轉換時檢查。不要用 transform／preprocess。
// ---------------------------------------------------------------------------

const ref = z.string().describe('行程內容中項目的代號');
const date = z.string().describe('YYYY-MM-DD，只能是今天到行程結束的日期');
const time = z.string().nullable().describe('HH:MM（24 小時制）；沒有精確時間時是 null');

const opSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('set_time').describe('改同一天的時間'),
    item: ref,
    startTime: z.string().describe('HH:MM'),
    endTime: time,
  }),
  z.object({ op: z.literal('skip').describe('這次不去'), item: ref }),
  z.object({
    op: z.literal('move_item').describe('移到別天，或同一天的別的時段'),
    item: ref,
    date,
    timeSlot: z.enum(TIME_SLOTS),
    startTime: time,
    endTime: time,
  }),
  z.object({
    op: z
      .literal('add_item')
      .describe('新增項目；用備案取代某個項目時，填 replacesItem 並另外 skip 原項目'),
    date,
    timeSlot: z.enum(TIME_SLOTS),
    startTime: time,
    endTime: time,
    category: z.enum(ITEM_CATEGORIES),
    title: z.string().describe('簡短的標題'),
    replacesItem: z.string().nullable().describe('取代的項目代號；不是備案時是 null'),
  }),
]);

export const aiAdjustmentSchema = z.object({
  explanation: z
    .string()
    .describe(
      '給使用者看的說明：為什麼這樣調整，以及方案做不到、要使用者自己處理的建議（例如先打電話確認）。不用調整時說明原因。',
    ),
  ops: z.array(opSchema).describe('調整的操作；不用調整時是空陣列'),
});

export type AiAdjustmentOutput = z.output<typeof aiAdjustmentSchema>;

// ---------------------------------------------------------------------------
// 給 AI 的行程內容
// ---------------------------------------------------------------------------

type ContextItem = ItemView & { ref: string; day_id: string; date: string };

export type AdjustmentContext = {
  // 給 AI 的行程內容（今天到行程結束的天與項目、住宿、提醒事項、旅伴限制）
  text: string;
  // 使用者所在地的現在：第一個可以調整的那一天的時區
  now: { date: string; time: string; timezone: string };
  // 可以調整的天（日期 → day id）
  days: ReadonlyMap<string, string>;
  // 可以調整的項目（代號 → 項目）
  items: ReadonlyMap<string, ContextItem>;
};

const REF_LENGTH = 8;
// 說明、備註只給前面的部分，控制送出的 token 數。
const DETAIL_MAX_LENGTH = 300;
// 行程內容的上限（字數）；超過時只給前面的天。
export const MAX_CONTEXT_LENGTH = 40_000;

function clip(text: string | null, max = DETAIL_MAX_LENGTH): string | null {
  const trimmed = text?.trim().replace(/\s*\n\s*/g, ' / ');
  if (!trimmed) return null;
  const chars = Array.from(trimmed);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : trimmed;
}

function timeText(item: {
  time_slot: TimeSlot;
  start_time: string | null;
  end_time: string | null;
}) {
  const start = item.start_time && toHourMinute(item.start_time);
  const end = item.end_time && toHourMinute(item.end_time);
  return [TIME_SLOT_LABELS[item.time_slot], start && (end ? `${start}–${end}` : start)]
    .filter(Boolean)
    .join(' ');
}

// 沒有可以調整的天（行程已經結束）時回傳 null。
export function buildAdjustmentContext(
  snapshot: OfflineSnapshot,
  now: Date,
  currentItemId: string | null,
): AdjustmentContext | null {
  const { trip } = snapshot;
  const editable = snapshot.days.filter(
    (day) => day.date >= localDate(resolveTimezone(day, trip.default_timezone), now),
  );
  const first = editable[0];
  if (!first) return null;
  const timezone = resolveTimezone(first, trip.default_timezone);

  // id 的前 8 碼當代號；同一趟行程撞到時用完整的 id。
  const allIds = snapshot.days.flatMap((day) => day.items.map((item) => item.id));
  const prefixes = allIds.map((id) => id.slice(0, REF_LENGTH));
  const refOf = (id: string) => {
    const prefix = id.slice(0, REF_LENGTH);
    return prefixes.filter((p) => p === prefix).length > 1 ? id : prefix;
  };

  const items = new Map<string, ContextItem>();
  const lines = [
    `行程：${trip.name}（${trip.start_date} 到 ${trip.end_date}）`,
    `現在：${localDate(timezone, now)} ${localTime(timezone, now)}（${timezone}）`,
  ];

  const scheduleLines: string[] = ['', '# 每日行程（今天到行程結束；只能調整這些天）'];
  for (const day of editable) {
    scheduleLines.push(`## ${day.date}${day.city ? ` ${day.city}` : ''}`);
    const sorted = sortItems(day.items);
    if (sorted.length === 0) scheduleLines.push('（沒有項目）');
    for (const item of sorted) {
      const itemRef = refOf(item.id);
      items.set(itemRef, { ...item, ref: itemRef, day_id: day.id, date: day.date });
      const status =
        item.done_at !== null ? '已完成' : item.skipped_at !== null ? '沒去（已跳過）' : null;
      scheduleLines.push(
        `- ${[itemRef, timeText(item), CATEGORY_LABELS[item.category], item.title, status, item.replaces_item_id && '備案項目'].filter(Boolean).join('｜')}`,
      );
      const places = item.item_places.map((place) => place.name).join('、');
      if (places) scheduleLines.push(`  地點：${places}`);
      const description = clip(item.description);
      if (description) scheduleLines.push(`  說明：${description}`);
      for (const fallback of item.fallbacks) {
        scheduleLines.push(
          `  備案：${fallback.condition ? `${clip(fallback.condition)} → ` : ''}${clip(fallback.alternative)}`,
        );
      }
    }
  }

  const current = currentItemId
    ? [...items.values()].find((item) => item.id === currentItemId)
    : undefined;
  if (current) lines.push(`使用者回報狀況時，正在進行：${current.ref}｜${current.title}`);

  // 只給還沒退房的住宿。
  const stays = snapshot.stays.filter((stay) => stay.check_out >= first.date);
  const stayLines = stays.map(
    (stay) =>
      `- ${stay.check_in} → ${stay.check_out}｜${stay.name}｜${STAY_STATUS_LABELS[stay.status]}${stay.note ? `｜${clip(stay.note)}` : ''}`,
  );
  const noteLines = snapshot.notes.map(
    (note) => `- ${note.topic}${note.content ? `：${clip(note.content)}` : ''}`,
  );
  const constraintLines = snapshot.constraints.map(
    (constraint) =>
      `- ${CONSTRAINT_KIND_LABELS[constraint.kind]}${constraint.subject ? `（${constraint.subject}）` : ''}：${clip(constraint.content)}`,
  );

  const sections = [
    ...lines,
    ...scheduleLines,
    ...(stayLines.length > 0 ? ['', '# 住宿', ...stayLines] : []),
    ...(noteLines.length > 0 ? ['', '# 提醒事項', ...noteLines] : []),
    ...(constraintLines.length > 0 ? ['', '# 旅伴限制', ...constraintLines] : []),
  ];
  let text = '';
  for (const line of sections) {
    const next = text ? `${text}\n${line}` : line;
    if (next.length > MAX_CONTEXT_LENGTH) break;
    text = next;
  }

  return {
    text,
    now: { date: localDate(timezone, now), time: localTime(timezone, now), timezone },
    days: new Map(editable.map((day) => [day.date, day.id])),
    items,
  };
}

// ---------------------------------------------------------------------------
// AI 的輸出 → 調整方案
// ---------------------------------------------------------------------------

export type AdjustmentProposal = {
  explanation: string;
  // AI 判斷不用調整（或所有操作都不合規則）時是 null：只顯示說明，沒有「套用」。
  plan: AdjustmentPlan | null;
  changes: AdjustmentChange[];
  // 不合規則而丟掉的操作數
  dropped: number;
};

// 與 adjustmentPlanSchema 的上限一致。
const MAX_OPS = 100;
const TITLE_MAX_LENGTH = 200;
const EXPLANATION_MAX_LENGTH = 2000;

function hourMinute(value: string | null): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? '');
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

// 結束時間要晚於開始時間，不支援跨午夜。
function endAfter(start: string | null, end: string | null): string | null {
  const value = hourMinute(end);
  return start && value && value > start ? value : null;
}

export function toAdjustmentProposal(
  output: AiAdjustmentOutput,
  context: AdjustmentContext,
): AdjustmentProposal {
  let dropped = 0;
  const touched = new Set<string>();
  const ops: AdjustmentOp[] = [];
  const adds: AdjustmentOp[] = [];

  // 一個項目只能出現在一個操作裡：套用時第一個操作會改掉 updated_at，第二個一定對不上（40001）。
  const claim = (itemRef: string): ContextItem | null => {
    const item = context.items.get(itemRef.trim());
    if (!item || touched.has(item.id)) return null;
    touched.add(item.id);
    return item;
  };

  for (const op of output.ops) {
    switch (op.op) {
      case 'set_time': {
        const item = claim(op.item);
        const start = hourMinute(op.startTime);
        if (!item || !start || !isPending(item)) {
          dropped++;
          break;
        }
        const end = endAfter(start, op.endTime);
        const oldStart = item.start_time && toHourMinute(item.start_time);
        if (start === oldStart && end === (item.end_time && toHourMinute(item.end_time))) break;
        ops.push({
          op: 'set_time',
          item_id: item.id,
          expected_updated_at: item.updated_at,
          start_time: start,
          end_time: end,
          // 和「延後」一樣：使用者特別選了別的時段（例如「整天」）就不動。
          time_slot:
            oldStart && item.time_slot !== timeSlotForTime(oldStart)
              ? item.time_slot
              : timeSlotForTime(start),
        });
        break;
      }
      case 'skip': {
        const item = claim(op.item);
        if (!item || !isPending(item)) {
          dropped++;
          break;
        }
        ops.push({ op: 'skip', item_id: item.id, expected_updated_at: item.updated_at });
        break;
      }
      case 'move_item': {
        const item = claim(op.item);
        const dayId = context.days.get(op.date.trim());
        if (!item || !dayId || item.done_at !== null) {
          dropped++;
          break;
        }
        const start = hourMinute(op.startTime);
        ops.push({
          op: 'move_item',
          item_id: item.id,
          expected_updated_at: item.updated_at,
          day_id: dayId,
          time_slot: start ? timeSlotForTime(start) : op.timeSlot,
          start_time: start,
          end_time: endAfter(start, op.endTime),
        });
        break;
      }
      case 'add_item': {
        const dayId = context.days.get(op.date.trim());
        const title = Array.from(op.title.trim()).slice(0, TITLE_MAX_LENGTH).join('').trim();
        const replaces = op.replacesItem ? context.items.get(op.replacesItem.trim()) : null;
        if (!dayId || !title || replaces === undefined) {
          dropped++;
          break;
        }
        const start = hourMinute(op.startTime);
        // 新增排在最後：取代項目的備案會把同時段後面的項目往後挪（改到 updated_at），
        // 排在前面會讓之後改那些項目的操作對不上。
        adds.push({
          op: 'add_item',
          day_id: dayId,
          title,
          time_slot: start ? timeSlotForTime(start) : op.timeSlot,
          category: op.category,
          start_time: start,
          end_time: endAfter(start, op.endTime),
          replaces_item_id: replaces?.id ?? null,
        });
        break;
      }
    }
  }

  const all = [...ops, ...adds];
  dropped += Math.max(0, all.length - MAX_OPS);
  const plan = all.length > 0 ? { ops: all.slice(0, MAX_OPS) } : null;
  const dayDates = new Map([...context.days].map(([dayDate, dayId]) => [dayId, dayDate]));
  const items: (AdjustableItem & { day_id: string })[] = [...context.items.values()];

  return {
    explanation: Array.from(output.explanation.trim()).slice(0, EXPLANATION_MAX_LENGTH).join(''),
    plan,
    changes: plan ? describePlan(plan, items, dayDates) : [],
    dropped,
  };
}
