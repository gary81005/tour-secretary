import { betaStandardSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/standard-schema';
import { describe, expect, it } from 'vitest';
import {
  aiItinerarySchema,
  aiSupplementSchema,
  countAiRows,
  isAiKey,
  mergeAiDraft,
  toAiDraft,
  type AiItineraryOutput,
  type AiSupplementOutput,
} from '@/lib/import/ai-draft';
import { draft, draftItem, draftStay } from './draft-fixtures';

const emptySupplement: AiSupplementOutput = {
  stays: [],
  notes: [],
  fallbacks: [],
  constraints: [],
};

const emptyItinerary: AiItineraryOutput = {
  ...emptySupplement,
  tripName: null,
  days: [],
  items: [],
};

const aiItem = (overrides: Partial<AiItineraryOutput['items'][number]> = {}) => ({
  date: '2027-03-05',
  timeSlot: 'morning' as const,
  startTime: null,
  endTime: null,
  category: 'sightseeing' as const,
  title: '淺草寺',
  description: null,
  ...overrides,
});

const aiStay = (overrides: Partial<AiSupplementOutput['stays'][number]> = {}) => ({
  name: '仙台站周邊',
  checkIn: '2027-03-08',
  checkOut: '2027-03-09',
  address: null,
  status: 'candidate' as const,
  confirmationCode: null,
  url: null,
  note: null,
  ...overrides,
});

describe('AI 的輸出格式', () => {
  it('可以轉成結構化輸出的 JSON schema（沒有 transform 等轉不了的寫法）', () => {
    for (const schema of [aiSupplementSchema, aiItinerarySchema]) {
      const format = betaStandardSchemaOutputFormat(schema);
      expect(format.schema).toMatchObject({ type: 'object', additionalProperties: false });
    }
  });

  it('解讀剩餘內容的格式沒有天與項目', () => {
    expect(Object.keys(aiSupplementSchema.shape)).toEqual([
      'stays',
      'notes',
      'fallbacks',
      'constraints',
    ]);
  });
});

describe('toAiDraft', () => {
  it('每一列加上 AI 的 key；項目有開始時間時，時段由時間決定', () => {
    const { draft: ai, dropped } = toAiDraft({
      ...emptyItinerary,
      tripName: '  東北之旅 ',
      days: [{ date: '2027-03-05', city: '東京' }],
      items: [
        aiItem({ timeSlot: 'morning', startTime: '17:00', endTime: '18:30', title: ' 抵達 ' }),
        aiItem({ title: '淺草寺', description: '  ' }),
      ],
    });
    expect(dropped).toBe(0);
    expect(ai.tripName).toBe('東北之旅');
    expect(ai.items).toEqual([
      expect.objectContaining({
        key: 'AI!item-1',
        row: 0,
        timeSlot: 'evening',
        startTime: '17:00',
        endTime: '18:30',
        title: '抵達',
        categorySource: 'ai',
        timeSlotGuessed: false,
      }),
      expect.objectContaining({ key: 'AI!item-2', row: 1, timeSlot: 'morning', description: null }),
    ]);
    expect(ai.items.every((item) => isAiKey(item.key))).toBe(true);
    expect(isAiKey('工作表1!B3')).toBe(false);
  });

  it('時間格式不對、結束時間沒有晚於開始時間時拿掉', () => {
    const { draft: ai } = toAiDraft({
      ...emptyItinerary,
      items: [
        aiItem({ startTime: '9:05', endTime: '08:00' }),
        aiItem({ startTime: '25:00', endTime: '10:00' }),
      ],
    });
    expect(ai.items.map((item) => [item.startTime, item.endTime])).toEqual([
      ['09:05', null],
      [null, null],
    ]);
  });

  it('天依日期排序、去掉重複；項目的日期沒有列在天裡時補上', () => {
    const { draft: ai } = toAiDraft({
      ...emptyItinerary,
      days: [
        { date: '2027-03-07', city: '仙台' },
        { date: '2027-03-05', city: '東京' },
        { date: '2027-03-05', city: '橫濱' },
      ],
      items: [aiItem({ date: '2027-03-06' })],
    });
    expect(ai.days).toEqual([
      { date: '2027-03-05', city: '東京' },
      { date: '2027-03-06', city: null },
      { date: '2027-03-07', city: '仙台' },
    ]);
  });

  it('日期不對、必填空白、退房沒有晚於入住的列丟掉並計數', () => {
    const { draft: ai, dropped } = toAiDraft({
      ...emptyItinerary,
      days: [{ date: '3/5', city: null }],
      items: [aiItem({ date: '2027-02-30' }), aiItem({ title: ' ' })],
      stays: [aiStay({ checkOut: '2027-03-08' }), aiStay()],
      notes: [{ topic: '', content: '內容' }],
      fallbacks: [{ date: '2027-03-09', itemTitle: '藏王樹冰', condition: null, alternative: '' }],
      constraints: [{ kind: 'diet', subject: null, content: ' ' }],
    });
    expect(dropped).toBe(6);
    expect(ai.days).toEqual([]);
    expect(ai.stays.map((stay) => stay.key)).toEqual(['AI!stay-2']);
    expect(countAiRows(ai)).toBe(1);
  });

  it('文字截到資料庫的長度上限；不是 http(s) 的網址拿掉', () => {
    const { draft: ai } = toAiDraft({
      ...emptySupplement,
      stays: [
        aiStay({ name: '旅'.repeat(250), url: 'javascript:alert(1)' }),
        aiStay({ url: ' https://example.com/stay ' }),
      ],
      notes: [{ topic: '主'.repeat(120), content: null }],
    });
    expect(Array.from(ai.stays[0].name)).toHaveLength(200);
    expect(ai.stays.map((stay) => stay.url)).toEqual([null, 'https://example.com/stay']);
    expect(Array.from(ai.notes[0].topic)).toHaveLength(100);
    expect(ai.days).toEqual([]);
    expect(ai.tripName).toBeNull();
  });
});

describe('mergeAiDraft', () => {
  const base = draft({
    scheduleSheet: '工作表1',
    days: [{ date: '2027-03-05', city: '東京' }],
    items: [draftItem('工作表1!B3', '2027-03-05', '淺草寺')],
    stays: [draftStay('住宿!2', '東京飯店', '2027-03-05', '2027-03-06')],
    issues: [
      { severity: 'warning', code: 'timeSlotUnrecognized', sheet: '工作表1', cell: 'A3' },
      { severity: 'warning', code: 'rowsIgnored', sheet: '工作表1', cell: 'A14' },
    ],
  });

  it('leftover：保留範本的天與項目，附加 AI 補的資料，拿掉「以後的內容不會匯入」', () => {
    const { draft: ai } = toAiDraft({
      ...emptySupplement,
      stays: [aiStay()],
      notes: [{ topic: '行李', content: null }],
    });
    const merged = mergeAiDraft(base, ai, 'leftover');
    expect(merged.items).toBe(base.items);
    expect(merged.stays?.map((stay) => stay.key)).toEqual(['住宿!2', 'AI!stay-1']);
    expect(merged.notes?.map((note) => note.key)).toEqual(['AI!note-1']);
    // AI 沒有解讀出的類別維持 null：覆蓋模式不會清空行程裡的那一類。
    expect(merged.fallbacks).toBeNull();
    expect(merged.constraints).toBeNull();
    expect(merged.issues.map((issue) => issue.code)).toEqual(['timeSlotUnrecognized']);
  });

  it('whole：整份換成 AI 的結果，範本解析的錯誤一併拿掉', () => {
    const { draft: ai } = toAiDraft({
      ...emptyItinerary,
      items: [aiItem()],
    });
    const merged = mergeAiDraft(base, ai, 'whole');
    expect(merged).toEqual({
      scheduleSheet: null,
      days: [{ date: '2027-03-05', city: null }],
      items: ai.items,
      stays: null,
      notes: null,
      fallbacks: null,
      constraints: null,
      issues: [],
    });
  });
});
