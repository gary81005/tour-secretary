import { z } from 'zod';
import { ITEM_CATEGORIES, STAY_STATUSES, TRAVELER_CONSTRAINT_KINDS } from '@/lib/trip/enums';
import { TIME_SLOTS, timeSlotForTime } from '@/lib/trip/time-slot';
import { isSafeHttpUrl } from '@/lib/url';
import type { AiScope } from './ai-source';
import { parseDateCell } from './cells';
import type {
  DraftConstraint,
  DraftDay,
  DraftFallback,
  DraftItem,
  DraftNote,
  DraftStay,
  ImportDraft,
} from './types';

// AI 匯入（ADR 0007 Q8–Q11）：AI 的輸出格式，以及轉成匯入草稿、合併進預覽。
//
// 輸出格式用結構化輸出（services/ai/generate.ts），API 保證符合這裡的 schema。
// schema 刻意寬鬆（不設長度、日期格式的限制）：zod 驗證失敗會讓整次結果作廢、白花一次，
// 所以長度在 toAiDraft() 截斷，格式不對的列丟掉並計數。不要用 transform／preprocess。

const text = z.string();
const optionalText = z.string().nullable();
const date = z.string().describe('YYYY-MM-DD');
const time = z.string().nullable().describe('HH:MM（24 小時制）；原文沒有寫時間時是 null');

const staySchema = z.object({
  name: text.describe('照原文；沒有旅館名稱時用地區，例如「仙台站周邊」'),
  checkIn: date,
  checkOut: date,
  address: optionalText,
  status: z
    .enum(STAY_STATUSES)
    .describe('預設 candidate；原文明確寫已訂或附確認碼才是 booked，寫已付款才是 paid'),
  confirmationCode: optionalText,
  url: optionalText.describe('http 或 https 網址'),
  note: optionalText.describe('建議區域、價格、待確認事項等'),
});

const noteSchema = z.object({
  topic: text.describe('簡短的主題，例如「行李」「訂房順序」'),
  content: optionalText,
});

const fallbackSchema = z.object({
  date: date.describe('要掛的項目的日期'),
  itemTitle: text.describe('要掛的項目的標題，和行程中的項目標題完全相同'),
  condition: optionalText.describe('什麼情況改用備案，例如「纜車停駛」'),
  alternative: text,
});

const constraintSchema = z.object({
  kind: z.enum(TRAVELER_CONSTRAINT_KINDS),
  subject: optionalText.describe('誰，例如「媽媽」；全體或沒寫時是 null'),
  content: text,
});

// 解讀剩餘內容：不能新增或修改天與項目。
export const aiSupplementSchema = z.object({
  stays: z.array(staySchema),
  notes: z.array(noteSchema),
  fallbacks: z.array(fallbackSchema),
  constraints: z.array(constraintSchema),
});

// 解讀整份檔案或貼上的文字：也產生天與項目。
export const aiItinerarySchema = aiSupplementSchema.extend({
  tripName: optionalText.describe('原文有寫行程名稱時照抄，否則 null'),
  days: z.array(z.object({ date, city: optionalText })),
  items: z.array(
    z.object({
      date,
      timeSlot: z.enum(TIME_SLOTS),
      startTime: time,
      endTime: time,
      category: z.enum(ITEM_CATEGORIES),
      title: text.describe('簡短的標題'),
      description: optionalText.describe('標題以外的細節'),
    }),
  ),
});

export type AiSupplementOutput = z.output<typeof aiSupplementSchema>;
export type AiItineraryOutput = z.output<typeof aiItinerarySchema>;

export type AiDraft = {
  tripName: string | null;
  days: DraftDay[];
  items: DraftItem[];
  stays: DraftStay[];
  notes: DraftNote[];
  fallbacks: DraftFallback[];
  constraints: DraftConstraint[];
};

// AI 解讀出的列，key 用這個開頭；預覽依此標「AI」。
const AI_KEY_PREFIX = 'AI!';

export function isAiKey(key: string): boolean {
  return key.startsWith(AI_KEY_PREFIX);
}

export function countAiRows(ai: AiDraft): number {
  return (
    ai.items.length +
    ai.stays.length +
    ai.notes.length +
    ai.fallbacks.length +
    ai.constraints.length
  );
}

// ---------------------------------------------------------------------------
// AI 的輸出 → 匯入草稿。長度上限與 payload-schema.ts、資料庫的 check constraint 一致。
// ---------------------------------------------------------------------------

function clip(value: string | null, max: number): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return Array.from(trimmed).slice(0, max).join('');
}

function isoDate(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? parseDateCell(value.trim()) : null;
}

function hourMinute(value: string | null): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? '');
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

// dropped：必填欄位空白或日期不對而沒有放進草稿的筆數。
export function toAiDraft(output: AiSupplementOutput | AiItineraryOutput): {
  draft: AiDraft;
  dropped: number;
} {
  let dropped = 0;
  // 回傳 null 的列丟掉並計數。
  const rows = <In, Out>(
    inputs: readonly In[],
    convert: (input: In, index: number) => Out | null,
  ) =>
    inputs.flatMap((input, index) => {
      const row = convert(input, index);
      if (row === null) dropped++;
      return row === null ? [] : [row];
    });
  const key = (kind: string, index: number) => `${AI_KEY_PREFIX}${kind}-${index + 1}`;

  const itinerary = 'items' in output ? output : null;

  const items = rows(itinerary?.items ?? [], (item, index): DraftItem | null => {
    const itemDate = isoDate(item.date);
    const title = clip(item.title, 200);
    if (!itemDate || !title) return null;
    const startTime = hourMinute(item.startTime);
    // 結束時間要晚於開始時間（不支援跨午夜）。
    const endTime = hourMinute(item.endTime);
    return {
      key: key('item', index),
      date: itemDate,
      // 同一天同一時段依 AI 輸出的順序排列。
      row: index,
      // 有開始時間時，時段和手動輸入一樣由時間決定。
      timeSlot: startTime ? timeSlotForTime(startTime) : item.timeSlot,
      startTime,
      endTime: startTime && endTime && endTime > startTime ? endTime : null,
      category: item.category,
      categorySource: 'ai',
      timeSlotGuessed: false,
      title,
      description: clip(item.description, 5000),
    };
  });

  // 天依日期排序、去掉重複；項目的日期沒有列在天裡時補上那一天。
  const cities = new Map<string, string | null>();
  for (const day of itinerary?.days ?? []) {
    const dayDate = isoDate(day.date);
    if (dayDate && !cities.has(dayDate)) cities.set(dayDate, clip(day.city, 50));
  }
  for (const item of items) if (!cities.has(item.date)) cities.set(item.date, null);
  const days = [...cities]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dayDate, city]): DraftDay => ({ date: dayDate, city }));

  const stays = rows(output.stays, (stay, index): DraftStay | null => {
    const name = clip(stay.name, 200);
    const checkIn = isoDate(stay.checkIn);
    const checkOut = isoDate(stay.checkOut);
    if (!name || !checkIn || !checkOut || checkOut <= checkIn) return null;
    const url = stay.url?.trim();
    return {
      key: key('stay', index),
      name,
      checkIn,
      checkOut,
      address: clip(stay.address, 500),
      status: stay.status,
      confirmationCode: clip(stay.confirmationCode, 100),
      url: isSafeHttpUrl(url) && url.length <= 2000 ? url : null,
      note: clip(stay.note, 5000),
    };
  });

  const notes = rows(output.notes, (note, index): DraftNote | null => {
    const topic = clip(note.topic, 100);
    if (!topic) return null;
    return { key: key('note', index), topic, content: clip(note.content, 5000) };
  });

  const fallbacks = rows(output.fallbacks, (fallback, index): DraftFallback | null => {
    const fallbackDate = isoDate(fallback.date);
    const itemTitle = clip(fallback.itemTitle, 200);
    const alternative = clip(fallback.alternative, 1000);
    if (!fallbackDate || !itemTitle || !alternative) return null;
    return {
      key: key('fallback', index),
      date: fallbackDate,
      itemTitle,
      condition: clip(fallback.condition, 500),
      alternative,
    };
  });

  const constraints = rows(output.constraints, (constraint, index): DraftConstraint | null => {
    const content = clip(constraint.content, 1000);
    if (!content) return null;
    return {
      key: key('constraint', index),
      kind: constraint.kind,
      subject: clip(constraint.subject, 50),
      content,
    };
  });

  return {
    draft: {
      tripName: clip(itinerary?.tripName ?? null, 100),
      days,
      items,
      stays,
      notes,
      fallbacks,
      constraints,
    },
    dropped,
  };
}

// ---------------------------------------------------------------------------
// 合併進預覽
// ---------------------------------------------------------------------------

// AI 沒有解讀出的類別維持 null（檔案沒有這一類）：覆蓋模式下 [] 會把行程裡那一類整批清空。
function rowsOrNull<T>(rows: T[]): T[] | null {
  return rows.length > 0 ? rows : null;
}

function appendRows<T>(base: T[] | null, rows: T[]): T[] | null {
  return rows.length > 0 ? [...(base ?? []), ...rows] : base;
}

// leftover：範本解析出的草稿加上 AI 補的住宿、提醒事項、備案、旅伴限制；
// 「第 N 列以後的內容不會匯入」的提醒已經由 AI 處理，拿掉。
// whole：整份換成 AI 的結果（範本解析的錯誤一併拿掉）。
export function mergeAiDraft(base: ImportDraft, ai: AiDraft, scope: AiScope): ImportDraft {
  if (scope === 'whole') {
    return {
      scheduleSheet: null,
      days: ai.days,
      items: ai.items,
      stays: rowsOrNull(ai.stays),
      notes: rowsOrNull(ai.notes),
      fallbacks: rowsOrNull(ai.fallbacks),
      constraints: rowsOrNull(ai.constraints),
      issues: [],
    };
  }
  return {
    ...base,
    stays: appendRows(base.stays, ai.stays),
    notes: appendRows(base.notes, ai.notes),
    fallbacks: appendRows(base.fallbacks, ai.fallbacks),
    constraints: appendRows(base.constraints, ai.constraints),
    issues: base.issues.filter((issue) => issue.code !== 'rowsIgnored'),
  };
}

// 貼上的文字沒有範本解析的結果，從空的草稿開始。
export const EMPTY_DRAFT: ImportDraft = {
  scheduleSheet: null,
  days: [],
  items: [],
  stays: null,
  notes: null,
  fallbacks: null,
  constraints: null,
  issues: [],
};
