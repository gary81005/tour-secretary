import { describe, expect, it } from 'vitest';
import { AI_DAILY_LIMIT, remainingAiUses } from '@/lib/ai/quota';

describe('remainingAiUses', () => {
  it('每天 20 次，用掉的扣掉', () => {
    expect(AI_DAILY_LIMIT).toBe(20);
    expect(remainingAiUses(0)).toBe(20);
    expect(remainingAiUses(19)).toBe(1);
  });

  it('同時送出而多用的次數不會變成負的', () => {
    expect(remainingAiUses(20)).toBe(0);
    expect(remainingAiUses(22)).toBe(0);
  });
});
