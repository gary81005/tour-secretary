import { countAiRows, EMPTY_DRAFT, mergeAiDraft, type AiDraft } from './ai-draft';
import type { AiSource } from './ai-source';
import type { ImportDraft } from './types';

// 匯入頁目前載入的內容：選好的 xlsx，或 AI 解讀過的貼上文字（ADR 0007 Q5、Q8）。

export type AiResultSummary = {
  // AI 解讀出、放進預覽的筆數（項目、住宿、提醒事項、備案、旅伴限制）。
  added: number;
  // 格式不對而沒有放進預覽的筆數。
  dropped: number;
};

export type LoadedFile = {
  draft: ImportDraft;
  // 貼上的文字是 null。
  fileName: string | null;
  // 匯入成新行程時預設的行程名稱。
  tripName: string;
  // 還可以交給 AI 解讀的內容；沒有、或已經解讀過時是 null。
  aiSource: AiSource | null;
  aiResult: AiResultSummary | null;
};

const MAX_TRIP_NAME_LENGTH = 100;

function clipName(name: string): string {
  return Array.from(name.trim()).slice(0, MAX_TRIP_NAME_LENGTH).join('');
}

export function loadedXlsx(
  fileName: string,
  draft: ImportDraft,
  aiSource: AiSource | null,
): LoadedFile {
  return {
    draft,
    fileName,
    // 預設行程名稱：檔名去掉副檔名。
    tripName: clipName(fileName.replace(/\.xlsx$/i, '')),
    aiSource,
    aiResult: null,
  };
}

// 貼上的文字：一律交給 AI，預覽只有 AI 解讀出的資料。
export function loadedText(ai: AiDraft, dropped: number): LoadedFile {
  return {
    draft: mergeAiDraft(EMPTY_DRAFT, ai, 'whole'),
    fileName: null,
    tripName: clipName(ai.tripName ?? ''),
    aiSource: null,
    aiResult: { added: countAiRows(ai), dropped },
  };
}

// xlsx 交給 AI 解讀後：合併進預覽，不能再解讀第二次。
export function withAiDraft(file: LoadedFile, ai: AiDraft, dropped: number): LoadedFile {
  if (!file.aiSource) return file;
  return {
    ...file,
    draft: mergeAiDraft(file.draft, ai, file.aiSource.scope),
    aiSource: null,
    aiResult: { added: countAiRows(ai), dropped },
  };
}
