import { describe, expect, it } from 'vitest';
import { aiSourceOf, MAX_SCHEDULE_SUMMARY_LENGTH, scheduleSummary } from '@/lib/import/ai-source';
import { parseWorkbook } from '@/lib/import/parse-workbook';
import type { SheetData } from '@/lib/import/types';
import { draft, draftItem } from './draft-fixtures';
import { d, sheet } from './helpers';

function sourceOf(sheets: SheetData[]) {
  return aiSourceOf(sheets, parseWorkbook(sheets));
}

const schedule = (...extraRows: (string | null)[][]) =>
  sheet('工作表1', [
    [d('2027-03-05'), null, d('2027-03-06'), null],
    ['東京', null, '仙台', null],
    ['上午', '淺草寺', '上午', '仙台城跡'],
    ...extraRows,
  ]);

describe('aiSourceOf', () => {
  it('範本完全解析得了時是 null', () => {
    expect(sourceOf([schedule()])).toBeNull();
    expect(
      sourceOf([
        schedule(),
        sheet('住宿', [
          ['名稱*', '入住日*', '退房日*'],
          ['東京飯店', d('2027-03-05'), d('2027-03-06')],
        ]),
      ]),
    ).toBeNull();
  });

  it('每日行程第一個整列空白以後的內容：一格一行，連續的列算一處', () => {
    const source = sourceOf([
      schedule(
        [null, null, null, null],
        ['交通', '東京→仙台搭新幹線', null, null],
        ['行李', '盡量精簡\n雪地穿防滑鞋', null, null],
        [null, null, null, null],
        ['飲食', null, '同行者不吃牛肉', null],
      ),
    ]);
    expect(source).toEqual({
      scope: 'leftover',
      blocks: 2,
      text: [
        '工作表1!A5: 交通',
        '工作表1!B5: 東京→仙台搭新幹線',
        '工作表1!A6: 行李',
        '工作表1!B6: 盡量精簡 / 雪地穿防滑鞋',
        '工作表1!A8: 飲食',
        '工作表1!C8: 同行者不吃牛肉',
      ].join('\n'),
    });
  });

  it('名稱認不出來的工作表整張送出；住宿等已知的工作表與「說明」不送', () => {
    const source = sourceOf([
      schedule(),
      sheet('說明', [['填寫說明']]),
      sheet('提醒事項', [['主題*', '內容']]),
      sheet('候選住宿', [
        ['區域', '旅館'],
        ['仙台', { text: 'APA 飯店', hyperlink: 'https://example.com/apa' }],
      ]),
    ]);
    expect(source).toEqual({
      scope: 'leftover',
      blocks: 1,
      text: [
        '候選住宿!A1: 區域',
        '候選住宿!B1: 旅館',
        '候選住宿!A2: 仙台',
        '候選住宿!B2: APA 飯店 (https://example.com/apa)',
      ].join('\n'),
    });
  });

  it('每日行程沒有日期或日期有錯時，整份檔案交給 AI（「說明」除外）', () => {
    const free = sheet('Sheet1', [['3/5 抵達東京'], ['3/6 淺草寺']]);
    expect(sourceOf([free, sheet('說明', [['填寫說明']])])).toEqual({
      scope: 'whole',
      blocks: 1,
      text: 'Sheet1!A1: 3/5 抵達東京\nSheet1!A2: 3/6 淺草寺',
    });

    const invalidDate = sheet('行程', [
      ['3/5', null],
      ['東京', null],
      ['上午', '淺草寺'],
    ]);
    expect(sourceOf([invalidDate])?.scope).toBe('whole');
  });

  it('只有已知名稱的工作表（例如只上傳備案）時不交給 AI', () => {
    expect(
      sourceOf([
        sheet('備案', [
          ['日期*', '項目標題*', '條件', '替代方案*'],
          [d('2027-03-05'), '淺草寺', '下雨', '改去博物館'],
        ]),
      ]),
    ).toBeNull();
  });
});

describe('scheduleSummary', () => {
  it('一行一個項目；沒有項目的天只有日期與城市', () => {
    const summary = scheduleSummary(
      draft({
        days: [
          { date: '2027-03-05', city: '東京' },
          { date: '2027-03-06', city: null },
        ],
        items: [
          {
            ...draftItem('a', '2027-03-05', '抵達東京機場'),
            timeSlot: 'evening',
            startTime: '17:00',
          },
          draftItem('b', '2027-03-05', '淺草寺'),
        ],
      }),
    );
    expect(summary).toBe(
      [
        '2027-03-05 東京｜傍晚 17:00｜抵達東京機場',
        '2027-03-05 東京｜上午｜淺草寺',
        '2027-03-06',
      ].join('\n'),
    );
  });

  it('超過上限時只保留前面完整的行', () => {
    const title = '景'.repeat(190);
    const items = Array.from({ length: 200 }, (_, i) => draftItem(`k${i}`, '2027-03-05', title));
    const summary = scheduleSummary(draft({ days: [{ date: '2027-03-05', city: null }], items }));
    expect(summary.length).toBeLessThanOrEqual(MAX_SCHEDULE_SUMMARY_LENGTH);
    expect(summary.split('\n').every((line) => line.endsWith(title))).toBe(true);
  });
});
