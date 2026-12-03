import { betaStandardSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/standard-schema';
import { describe, expect, it } from 'vitest';
import type { OfflineDay, OfflineSnapshot } from '@/lib/offline/snapshot';
import {
  aiAdjustmentSchema,
  buildAdjustmentContext,
  toAdjustmentProposal,
  type AiAdjustmentOutput,
} from '@/lib/trip/ai-adjustment';
import type { ItemView } from '@/lib/trip/item-view';

// 2027-03-12 10:00（東京）：3/11 已經過去，3/12 是今天。
const NOW = new Date('2027-03-12T01:00:00Z');

const item = (id: string, overrides: Partial<ItemView> = {}): ItemView => ({
  id,
  title: `項目 ${id.slice(0, 2)}`,
  time_slot: 'morning',
  category: 'sightseeing',
  start_time: null,
  end_time: null,
  description: null,
  url: null,
  position: 0,
  done_at: null,
  skipped_at: null,
  updated_at: `updated-${id.slice(0, 2)}`,
  replaces_item_id: null,
  item_places: [],
  fallbacks: [],
  ...overrides,
});

const day = (
  id: string,
  date: string,
  items: ItemView[],
  city: string | null = null,
): OfflineDay => ({
  id,
  date,
  city,
  timezone: null,
  items,
});

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const D = 'dddddddd-0000-4000-8000-000000000004';
const PAST = 'eeeeeeee-0000-4000-8000-000000000005';

const snapshot: OfflineSnapshot = {
  version: 2,
  tripId: 'trip',
  fetchedAt: NOW.toISOString(),
  trip: {
    id: 'trip',
    name: '東北秘境探險',
    start_date: '2027-03-11',
    end_date: '2027-03-13',
    default_timezone: 'Asia/Tokyo',
  },
  days: [
    day('day-11', '2027-03-11', [item(PAST, { title: '銀山溫泉' })], '山形市'),
    day(
      'day-12',
      '2027-03-12',
      [
        item(A, {
          title: '仙台城跡',
          start_time: '09:00:00',
          end_time: '10:00:00',
          done_at: '2027-03-12T00:30:00Z',
        }),
        item(B, {
          title: '松島遊船',
          time_slot: 'afternoon',
          start_time: '14:00:00',
          item_places: [{ id: 'p', name: '松島海岸', position: 0, place_id: 'google-id' }],
          fallbacks: [{ id: 'f', condition: '停駛', alternative: '瑞巖寺', position: 0 }],
        }),
        item(C, { title: '牛舌晚餐', time_slot: 'night', category: 'meal' }),
      ],
      '仙台',
    ),
    day('day-13', '2027-03-13', [item(D, { title: '仙台機場', time_slot: 'noon' })]),
  ],
  stays: [
    {
      id: 's1',
      name: '山形站前飯店',
      check_in: '2027-03-10',
      check_out: '2027-03-12',
      address: null,
      status: 'booked',
      confirmation_code: 'X1',
      url: null,
      note: null,
      place_id: 'google-stay',
    },
    {
      id: 's0',
      name: '東京飯店',
      check_in: '2027-03-05',
      check_out: '2027-03-08',
      address: null,
      status: 'paid',
      confirmation_code: null,
      url: null,
      note: null,
      place_id: null,
    },
  ],
  notes: [{ id: 'n', topic: '行李', content: '雪地穿防滑鞋', position: 0 }],
  constraints: [{ id: 'c', kind: 'diet', subject: '媽媽', content: '不吃牛肉' }],
};

const context = () => buildAdjustmentContext(snapshot, NOW, B)!;

const output = (ops: AiAdjustmentOutput['ops']): AiAdjustmentOutput => ({
  explanation: '  松島遊船改到明天。 ',
  ops,
});

describe('aiAdjustmentSchema', () => {
  it('可以轉成結構化輸出的 JSON schema', () => {
    const format = betaStandardSchemaOutputFormat(aiAdjustmentSchema);
    expect(format.schema).toMatchObject({ type: 'object', additionalProperties: false });
  });
});

describe('buildAdjustmentContext', () => {
  it('只給今天到行程結束的天；項目用 id 前 8 碼當代號', () => {
    const { text, days, items, now } = context();
    expect(now).toEqual({ date: '2027-03-12', time: '10:00', timezone: 'Asia/Tokyo' });
    expect([...days.keys()]).toEqual(['2027-03-12', '2027-03-13']);
    expect([...items.keys()]).toEqual(['aaaaaaaa', 'bbbbbbbb', 'cccccccc', 'dddddddd']);
    expect(text).not.toContain('銀山溫泉');
    expect(text).toContain('使用者回報狀況時，正在進行：bbbbbbbb｜松島遊船');
    expect(text).toContain('- aaaaaaaa｜上午 09:00–10:00｜景點｜仙台城跡｜已完成');
    expect(text).toContain('  地點：松島海岸');
    expect(text).toContain('  備案：停駛 → 瑞巖寺');
    expect(text).toContain('## 2027-03-13\n- dddddddd｜中午｜景點｜仙台機場');
    expect(text).toContain('- 飲食（媽媽）：不吃牛肉');
  });

  it('不給 Google 的資料（地點 ID）；已經退房的住宿不給', () => {
    const { text } = context();
    expect(text).not.toContain('google-id');
    expect(text).not.toContain('google-stay');
    expect(text).toContain('山形站前飯店');
    expect(text).not.toContain('東京飯店');
  });

  it('旅伴限制、提醒事項、住宿放在每日行程前面', () => {
    const { text } = context();
    const order = ['# 旅伴限制', '# 提醒事項', '# 住宿', '# 每日行程'].map((title) =>
      text.indexOf(title),
    );
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('行程太長時只給前面的天，後面的天不能調整；旅伴限制不會被截掉', () => {
    // 說明只給前 300 字：每天 8 個項目約 2,700 字，30 天超過 40,000 字。
    const days = Array.from({ length: 30 }, (_, index) =>
      day(
        `day-${index}`,
        `2027-04-${String(index + 1).padStart(2, '0')}`,
        Array.from({ length: 8 }, (_, position) =>
          item(`${String(index * 10 + position).padStart(8, '0')}-0000-4000-8000-000000000000`, {
            description: '說明'.repeat(400),
          }),
        ),
      ),
    );
    const built = buildAdjustmentContext(
      { ...snapshot, days },
      new Date('2027-04-01T01:00:00Z'),
      null,
    )!;
    expect(built.text.length).toBeLessThanOrEqual(40_000);
    expect(built.text).toContain('- 飲食（媽媽）：不吃牛肉');
    expect(built.days.size).toBeGreaterThan(0);
    expect(built.days.size).toBeLessThan(30);
    const lastDate = [...built.days.keys()].at(-1);
    expect(built.text).toContain(`只列出 2027-04-01 到 ${lastDate}`);
    expect(built.text).not.toContain('## 2027-04-30');
    expect([...built.items.values()].every((entry) => built.days.has(entry.date))).toBe(true);
  });

  it('行程已經結束時是 null', () => {
    expect(buildAdjustmentContext(snapshot, new Date('2027-03-14T01:00:00Z'), null)).toBeNull();
  });
});

describe('toAdjustmentProposal', () => {
  it('代號換成項目 id 與預覽當下的 updated_at，日期換成 day id；新增排在最後', () => {
    const proposal = toAdjustmentProposal(
      output([
        { op: 'skip', item: 'bbbbbbbb' },
        {
          op: 'add_item',
          date: '2027-03-12',
          timeSlot: 'morning',
          startTime: '14:30',
          endTime: '16:00',
          category: 'sightseeing',
          title: ' 瑞巖寺 ',
          replacesItem: 'bbbbbbbb',
        },
        {
          op: 'move_item',
          item: 'cccccccc',
          date: '2027-03-13',
          timeSlot: 'night',
          startTime: null,
          endTime: '20:00',
        },
      ]),
      context(),
    );
    expect(proposal.explanation).toBe('松島遊船改到明天。');
    expect(proposal.dropped).toBe(0);
    expect(proposal.plan?.ops).toEqual([
      { op: 'skip', item_id: B, expected_updated_at: 'updated-bb' },
      {
        op: 'move_item',
        item_id: C,
        expected_updated_at: 'updated-cc',
        day_id: 'day-13',
        time_slot: 'night',
        start_time: null,
        end_time: null,
      },
      {
        op: 'add_item',
        day_id: 'day-12',
        title: '瑞巖寺',
        // 有開始時間時，時段由時間決定。
        time_slot: 'afternoon',
        category: 'sightseeing',
        start_time: '14:30',
        end_time: '16:00',
        replaces_item_id: B,
      },
    ]);
    expect(proposal.changes.map((change) => change.kind)).toEqual(['skip', 'move', 'add']);
    expect(proposal.changes[1]).toMatchObject({
      from: { date: '2027-03-12', slot: 'night' },
      to: { date: '2027-03-13', slot: 'night' },
    });
  });

  it('不合規則的操作丟掉並計數：過去的天、已完成、不存在的代號、同一個項目兩次', () => {
    const proposal = toAdjustmentProposal(
      output([
        { op: 'set_time', item: 'aaaaaaaa', startTime: '11:00', endTime: null },
        { op: 'skip', item: 'eeeeeeee' },
        { op: 'skip', item: 'zzzzzzzz' },
        {
          op: 'move_item',
          item: 'bbbbbbbb',
          date: '2027-03-11',
          timeSlot: 'morning',
          startTime: null,
          endTime: null,
        },
        { op: 'set_time', item: 'dddddddd', startTime: '11:30', endTime: '11:00' },
        { op: 'skip', item: 'dddddddd' },
        {
          op: 'add_item',
          date: '2027-03-12',
          timeSlot: 'night',
          startTime: null,
          endTime: null,
          category: 'meal',
          title: '海鮮晚餐',
          replacesItem: 'zzzzzzzz',
        },
      ]),
      context(),
    );
    expect(proposal.dropped).toBe(6);
    expect(proposal.plan?.ops).toEqual([
      {
        op: 'set_time',
        item_id: D,
        expected_updated_at: 'updated-dd',
        start_time: '11:30',
        end_time: null,
        time_slot: 'noon',
      },
    ]);
    expect(proposal.changes).toEqual([
      expect.objectContaining({
        kind: 'time',
        date: '2027-03-13',
        from: { start: null, end: null, slot: 'noon' },
        to: { start: '11:30', end: null, slot: 'noon' },
      }),
    ]);
  });

  it('已跳過的項目不能移到別天（移走會取消跳過）', () => {
    const skipped = {
      ...snapshot,
      days: snapshot.days.map((entry) =>
        entry.id === 'day-12'
          ? {
              ...entry,
              items: entry.items.map((current) =>
                current.id === C ? { ...current, skipped_at: '2027-03-12T00:00:00Z' } : current,
              ),
            }
          : entry,
      ),
    };
    const proposal = toAdjustmentProposal(
      output([
        {
          op: 'move_item',
          item: 'cccccccc',
          date: '2027-03-13',
          timeSlot: 'night',
          startTime: null,
          endTime: null,
        },
      ]),
      buildAdjustmentContext(skipped, NOW, null)!,
    );
    expect(proposal.dropped).toBe(1);
    expect(proposal.plan).toBeNull();
  });

  it('不用調整時沒有方案，只有說明；和原本相同的時間不算變動', () => {
    const proposal = toAdjustmentProposal(
      output([{ op: 'set_time', item: 'bbbbbbbb', startTime: '14:00', endTime: null }]),
      context(),
    );
    expect(proposal.plan).toBeNull();
    expect(proposal.changes).toEqual([]);
    expect(proposal.dropped).toBe(0);
  });
});
