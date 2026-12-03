// 把資料包進提示的 XML 標籤（<trip>、<content>…）。
// 資料裡出現同名的標籤（例如項目標題寫了 </trip>）時把 < 換成全形，讓資料無法提早結束標籤、
// 假裝成提示的其他部分。輸出另外經過 schema 與規則檢查，這裡只是多一層防護。

const PROMPT_TAGS = ['trip', 'event', 'previous', 'comment', 'content', 'schedule'] as const;

export type PromptTag = (typeof PROMPT_TAGS)[number];

const TAG_PATTERN = new RegExp(`<(\\s*/?\\s*(?:${PROMPT_TAGS.join('|')})\\b)`, 'gi');

export function tagged(tag: PromptTag, content: string): string {
  return `<${tag}>\n${content.replace(TAG_PATTERN, '＜$1')}\n</${tag}>`;
}
