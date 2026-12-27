export const MAX_MEMO_TAG_LENGTH = 12;
export function newMemoTag(raw: string): string {
  return Array.from(raw.trim().replace(/^#+/, '')).slice(0, MAX_MEMO_TAG_LENGTH).join('');
}
/** Preserve legacy tags as-is; only newly entered tokens use the design's length limit. */
export function addMemoTags(existing: readonly string[], raw: readonly string[]): string[] {
  return [...new Set([...existing, ...raw.map(newMemoTag).filter(Boolean)])];
}
export function splitMemoTagInput(value: string): { completed: string[]; draft: string } {
  const parts = value.split(/[,，\s]+/u), draft = parts.pop() ?? '';
  return { completed: parts.map(newMemoTag).filter(Boolean), draft: Array.from(draft).slice(0, MAX_MEMO_TAG_LENGTH + 1).join('') };
}
export function memoTagSuggestions(all: readonly string[], selected: readonly string[], draft: string) {
  const query = newMemoTag(draft);
  return { query, isNew: !!query && !selected.includes(query) && !all.includes(query), suggestions: [...new Set(all)].filter(tag => !selected.includes(tag) && (!query || tag.includes(query))).slice(0, 8) };
}
export function ignoredMemoBodyTags(selected: readonly string[], body: string): Set<string> {
  return new Set(Array.from(body.matchAll(/(?:^|\s)#([^\s#，,]+)/g), match => match[1]).filter(tag => !selected.includes(tag)));
}
export function savedMemoTags(selected: readonly string[], draft: string, body: string, removed: ReadonlySet<string>): string[] {
  const tokens = draft.split(/[,，\s]+/u);
  const hashtags = Array.from(body.matchAll(/(?:^|\s)#([^\s#，,]+)/g), match => match[1]).filter(tag => !removed.has(tag) && !removed.has(newMemoTag(tag)));
  return addMemoTags(addMemoTags(selected, tokens), hashtags);
}
