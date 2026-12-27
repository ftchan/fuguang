import { extractText, normalizeSearch, type ContentNode } from './document';
import { isOperableBlock } from './blockAddress';
export interface InternalAddress { documentId: string; blockId?: string; version?: 'draft' | 'published' }
export interface BlockEntry { blockId: string; type: string; text: string; level: number; order: number }
export function internalLink(address: InternalAddress) {
  return `shiye://document/${encodeURIComponent(address.documentId)}${address.version === 'draft' ? '?version=draft' : ''}${address.blockId ? `#${encodeURIComponent(address.blockId)}` : ''}`;
}
export function parseInternalLink(value: string): InternalAddress | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'shiye:' || url.hostname !== 'document' || !/^\/[a-zA-Z0-9_-]{1,128}$/.test(url.pathname)) return null;
    const blockId = decodeURIComponent(url.hash.slice(1));
    if (blockId.length > 256 || /[\x00-\x1f]/.test(blockId)) return null;
    return { documentId: url.pathname.slice(1), blockId: blockId || undefined, version: url.searchParams.get('version') === 'draft' ? 'draft' : 'published' };
  } catch { return null; }
}
export function collectBlocks(root: ContentNode): BlockEntry[] {
  const result: BlockEntry[] = [], counts = new Map<string, number>();
  const visit = (node: ContentNode) => {
    const id = node.attrs?.id;
    if (typeof id === 'string' && id.trim()) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (isOperableBlock(node)) result.push({ blockId: id, type: node.type, text: extractText(node), level: node.type === 'heading' ? Number(node.attrs?.level) || 1 : 0, order: result.length });
    }
    node.content?.forEach(visit);
  };
  visit(root);
  return result.filter(item => counts.get(item.blockId) === 1);
}
export function searchSource(root: ContentNode, query: string) {
  const needle = normalizeSearch(query);
  const blocks = collectBlocks(root).filter(b => !['bulletList','orderedList','taskList','listItem','taskItem','blockquote'].includes(b.type));
  const match = needle ? blocks.find(b => normalizeSearch(b.text).includes(needle)) : undefined;
  return { blockId: match?.blockId, text: match?.text ?? extractText(root) };
}
export function searchHit(root: ContentNode, query: string): { blockId?: string; snippet: string } {
  const { blockId, text } = searchSource(root, query);
  const needle = normalizeSearch(query), at = needle ? normalizeSearch(text).indexOf(needle) : 0;
  const start = Math.max(0, at - 35);
  return { blockId, snippet: `${start ? '…' : ''}${text.slice(start, start + 160)}${text.length > start + 160 ? '…' : ''}` };
}
