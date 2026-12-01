import { describe, expect, it } from 'vitest';
import { buildImportPrompt } from '@/lib/ai/import-prompt';

describe('buildImportPrompt', () => {
  it('leftover：附上已經匯入的天與項目，要求不能改天與項目', () => {
    const prompt = buildImportPrompt({
      source: 'leftover',
      content: '工作表1!A15: 東北交通',
      schedule: '2027-03-05 東京｜傍晚 17:00｜抵達東京機場',
      trip: { startDate: '2027-03-05', endDate: '2027-03-14' },
      today: '2026-12-01',
    });
    expect(prompt).toContain('今天：2026-12-01');
    expect(prompt).toContain('要匯入的行程目前是 2027-03-05 到 2027-03-14。');
    expect(prompt).toContain('<schedule>\n2027-03-05 東京｜傍晚 17:00｜抵達東京機場\n</schedule>');
    expect(prompt).toContain('不能新增或修改天與項目');
    expect(prompt).toContain('<content>\n工作表1!A15: 東北交通\n</content>');
  });

  it('貼上的文字：沒有行程時不提日期範圍', () => {
    const prompt = buildImportPrompt({
      source: 'text',
      content: '3/5 抵達東京',
      schedule: null,
      trip: null,
      today: '2026-12-01',
    });
    expect(prompt).not.toContain('要匯入的行程');
    expect(prompt).not.toContain('<schedule>');
    expect(prompt).toContain('使用者貼上的行程文字');
  });
});
