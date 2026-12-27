import '../storage/sharedRuntime';
export * from '@yumo/core/domain/memo.ts';

import type { ContentNode } from './document';

// Enter creates an unchecked continuation. Omit only blank trailing items
// when publishing, preserving the editor draft, media and checked tasks.
export function withoutEmptyTaskTail(doc: ContentNode): ContentNode {
  const blocks = doc.content;
  if (doc.type !== 'doc' || !blocks?.length) return doc;
  let i = blocks.length - 1;
  while (i > 0 && blocks[i].type === 'paragraph' && !blocks[i].content?.length) i--;
  const list = blocks[i];
  if (list.type !== 'taskList' || !list.content?.length) return doc;
  let end = list.content.length;
  while (end) {
    const item = list.content[end - 1];
    if (item.type !== 'taskItem' || item.attrs?.checked || item.content?.length !== 1) break;
    const line = item.content[0];
    if (line.type !== 'paragraph' || line.content?.some(n => n.type !== 'text' || n.text?.trim())) break;
    end--;
  }
  if (end === list.content.length || (!end && blocks.length === 1)) return doc;
  const content = blocks.slice();
  if (end) content[i] = { ...list, content: list.content.slice(0, end) };
  else content.splice(i, 1);
  return { ...doc, content };
}
