import { describe, expect, it } from 'vitest';
import { buildAdjustmentPrompt } from '@/lib/ai/adjustment-prompt';

describe('buildAdjustmentPrompt', () => {
  it('行程與狀況分開包起來', () => {
    const prompt = buildAdjustmentPrompt({
      context: '行程：東北',
      event: '纜車停駛',
      previous: null,
    });
    expect(prompt).toContain('<trip>\n行程：東北\n</trip>');
    expect(prompt).toContain('<event>\n纜車停駛\n</event>');
    expect(prompt).not.toContain('<previous>');
  });

  it('重新提案：附上上一次的提案與意見；沒有意見時要求換個做法', () => {
    const withComment = buildAdjustmentPrompt({
      context: '行程',
      event: '下雨',
      previous: { proposal: '{"ops":[]}', comment: '松島不要取消' },
    });
    expect(withComment).toContain('<previous>\n{"ops":[]}\n</previous>');
    expect(withComment).toContain('<comment>\n松島不要取消\n</comment>');

    const withoutComment = buildAdjustmentPrompt({
      context: '行程',
      event: '下雨',
      previous: { proposal: '{}', comment: null },
    });
    expect(withoutComment).toContain('請換一個不同的做法');
  });
});
