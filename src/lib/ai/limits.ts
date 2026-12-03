// 臨時事件 AI 提案的輸入上限（ADR 0007 Q12）：使用者描述發生什麼事、重新提案時補的意見。
// 獨立一個檔案：面板（Client Component）只需要這兩個數字，不用帶進 schema 與詞彙表。

export const MAX_EVENT_LENGTH = 500;
export const MAX_COMMENT_LENGTH = 500;
