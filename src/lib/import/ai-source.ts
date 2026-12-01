import { cellAddress, cellText, cellUrl, isBlankRow } from './cells';
import { FIRST_ITEM_ROW, findFirstBlankRow } from './schedule-sheet';
import type { CellValue, ImportDraft, SheetData } from './types';
import { NON_SCHEDULE_SHEET_NAMES, SHEET_NAMES, TIME_SLOT_LABELS } from './vocabulary';

// xlsx 中要交給 AI 解讀的內容（ADR 0007 Q5、Q6）。檔案在瀏覽器解析，只有這裡挑出的儲存格
// 轉成「工作表!儲存格: 內容」的文字送到伺服器。
// - leftover：範本解析得出每日行程，只送解析不了的部分：每日行程第一個整列空白以後的內容，
//   以及名稱認不出來的工作表。AI 只補住宿、提醒事項、備案、旅伴限制。
// - whole：每日行程解析失敗（沒有日期或日期有錯），送整份檔案，AI 也產生天與項目。

// 送給 AI 的內容上限（字數），貼上的文字也一樣。超過時擋下，請使用者分次附加。
export const MAX_AI_SOURCE_LENGTH = 20_000;

export type AiScope = 'leftover' | 'whole';

export type AiSource = {
  scope: AiScope;
  text: string;
  // 有幾處內容：連續的非空白列算一處（「有 N 處內容沒有匯入」）。
  blocks: number;
};

type Region = { sheet: SheetData; fromRow: number };

// 沒有要交給 AI 的內容時回傳 null。
export function aiSourceOf(sheets: readonly SheetData[], draft: ImportDraft): AiSource | null {
  const scheduleSheet = sheets.find((sheet) => sheet.name === draft.scheduleSheet);
  const scheduleFailed =
    scheduleSheet !== undefined &&
    (draft.days.length === 0 ||
      draft.issues.some(
        (issue) => issue.severity === 'error' && issue.sheet === draft.scheduleSheet,
      ));

  const regions: Region[] = scheduleFailed
    ? // 範本的「說明」工作表只有填寫說明。
      sheets
        .filter((sheet) => sheet.name.trim() !== SHEET_NAMES.instructions)
        .map((sheet) => ({ sheet, fromRow: 0 }))
    : [
        ...(scheduleSheet
          ? [
              {
                sheet: scheduleSheet,
                fromRow: findFirstBlankRow(scheduleSheet, FIRST_ITEM_ROW),
              },
            ]
          : []),
        ...sheets
          .filter(
            (sheet) =>
              sheet !== scheduleSheet && !NON_SCHEDULE_SHEET_NAMES.includes(sheet.name.trim()),
          )
          .map((sheet) => ({ sheet, fromRow: 0 })),
      ];

  const lines: string[] = [];
  let blocks = 0;
  for (const { sheet, fromRow } of regions) {
    let inBlock = false;
    sheet.rows.forEach((cells, row) => {
      if (row < fromRow) return;
      if (isBlankRow(cells)) {
        inBlock = false;
        return;
      }
      if (!inBlock) blocks++;
      inBlock = true;
      cells.forEach((value, col) => {
        const text = cellLine(value);
        if (text) lines.push(`${sheet.name}!${cellAddress(row, col)}: ${text}`);
      });
    });
  }

  if (lines.length === 0) return null;
  return { scope: scheduleFailed ? 'whole' : 'leftover', text: lines.join('\n'), blocks };
}

// 一格一行：儲存格內的換行改成「 / 」；超連結的網址和顯示文字不同時一起附上。
function cellLine(value: CellValue): string {
  const text = cellText(value).replace(/\s*\r?\n\s*/g, ' / ');
  const url = cellUrl(value);
  if (url === cellText(value)) return text;
  return text ? `${text} (${url})` : url;
}

// 範本已經匯入的天與項目，送給 AI 的上限（字數）。一般行程遠小於此；超過時只送前面的部分。
export const MAX_SCHEDULE_SUMMARY_LENGTH = 30_000;

// 解讀剩餘內容時，一併送出範本已經解析出的天與項目（AI 要用來推斷年份、把備案掛到項目）。
// 一行一個項目：「2027-03-09 藏王溫泉｜上午 09:00｜藏王樹冰」；沒有項目的天只有日期與城市。
export function scheduleSummary(draft: ImportDraft): string {
  const lines = draft.days.flatMap((day) => {
    const head = day.city ? `${day.date} ${day.city}` : day.date;
    const items = draft.items.filter((item) => item.date === day.date);
    if (items.length === 0) return [head];
    return items.map((item) => {
      const slot = [TIME_SLOT_LABELS[item.timeSlot], item.startTime].filter(Boolean).join(' ');
      return `${head}｜${slot}｜${item.title}`;
    });
  });
  let summary = '';
  for (const line of lines) {
    const next = summary ? `${summary}\n${line}` : line;
    if (next.length > MAX_SCHEDULE_SUMMARY_LENGTH) break;
    summary = next;
  }
  return summary;
}
