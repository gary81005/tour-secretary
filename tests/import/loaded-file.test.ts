import { describe, expect, it } from 'vitest';
import { toAiDraft } from '@/lib/import/ai-draft';
import { loadedText, loadedXlsx, withAiDraft } from '@/lib/import/loaded-file';
import { draft } from './draft-fixtures';

const aiDraft = (tripName: string | null) =>
  toAiDraft({
    tripName,
    days: [],
    items: [],
    stays: [],
    notes: [
      { topic: '行李', content: null },
      { topic: '', content: null },
    ],
    fallbacks: [],
    constraints: [],
  });

describe('loaded-file', () => {
  it('xlsx：預設行程名稱是去掉副檔名的檔名', () => {
    const file = loadedXlsx('東北秘境探險.XLSX', draft(), null);
    expect(file.tripName).toBe('東北秘境探險');
    expect(file.aiResult).toBeNull();
  });

  it('貼上的文字：行程名稱用 AI 讀出的名稱，沒有時空白', () => {
    const { draft: ai, dropped } = aiDraft('東北之旅');
    const file = loadedText(ai, dropped);
    expect(file.fileName).toBeNull();
    expect(file.tripName).toBe('東北之旅');
    expect(file.draft.notes?.map((note) => note.topic)).toEqual(['行李']);
    expect(file.aiResult).toEqual({ added: 1, dropped: 1 });
    expect(loadedText(aiDraft(null).draft, 0).tripName).toBe('');
  });

  it('xlsx 交給 AI 解讀後合併，不能再解讀第二次', () => {
    const file = loadedXlsx('trip.xlsx', draft(), { scope: 'leftover', text: 'x', blocks: 1 });
    const { draft: ai, dropped } = aiDraft(null);
    const interpreted = withAiDraft(file, ai, dropped);
    expect(interpreted.aiSource).toBeNull();
    expect(interpreted.aiResult).toEqual({ added: 1, dropped: 1 });
    expect(interpreted.draft.notes).toHaveLength(1);
    expect(withAiDraft(interpreted, ai, dropped)).toBe(interpreted);
  });
});
