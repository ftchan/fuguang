import type { ContentNode } from './document';

/** IDs are stable within a document; conflict copies have another documentId. */
export interface BlockAddress {
  documentId: string;
  blockId: string;
}

export const operableBlockTypes: ReadonlySet<string> = new Set([
  'paragraph', 'heading', 'blockquote', 'codeBlock', 'image', 'horizontalRule',
  'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'table',
  'documentLink', 'documentEmbed', 'fold', 'callout', 'columns', 'yuCard',
]);

export function isOperableBlock(node: ContentNode): boolean {
  return operableBlockTypes.has(node.type);
}

/** Ambiguous legacy IDs must not silently point to the wrong content. */
export function findBlock(content: ContentNode, blockId: string): ContentNode | null {
  if (!blockId.trim()) return null;
  let result: ContentNode | null = null;
  let count = 0;
  const visit = (node: ContentNode) => {
    if (node.attrs?.id === blockId) { result = node; count++; }
    node.content?.forEach(visit);
  };
  visit(content);
  return count === 1 ? result : null;
}
