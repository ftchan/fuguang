import type { ContentNode } from './document';
/** Preserve readable line structure and checked tasks in compact memo cards. */
export function memoPreview(node: ContentNode): string {
  if (node.type === 'image') return '';
  if (node.type === 'text') return node.text ?? '';
  const children = node.content ?? [];
  if (node.type === 'taskList') return children.map(child => `${child.attrs?.checked ? '☑' : '☐'} ${memoPreview(child)}`).join('\n');
  if (node.type === 'bulletList') return children.map(child => `• ${memoPreview(child)}`).join('\n');
  if (node.type === 'orderedList') return children.map((child, i) => `${Number(node.attrs?.start ?? 1) + i}. ${memoPreview(child)}`).join('\n');
  return [node.text ?? '', ...children.map(memoPreview)].filter(Boolean).join(['paragraph', 'heading'].includes(node.type) ? '' : '\n');
}
