import type { Node } from '@tiptap/pm/model'
import { extractText } from '@yumo/core/domain/document.ts'

// ProseMirror shares unchanged subtrees. Separators added by extractText
// are whitespace, so each subtree's non-space count is additive.
const counts = new WeakMap<Node, number>()
export function editorWordCount(node: Node): number {
  const cached = counts.get(node)
  if (cached !== undefined) return cached
  const text = node.text ?? extractText({ type: node.type.name, attrs: node.attrs })
  let count = text.replace(/\s/g, '').length
  node.forEach(child => { count += editorWordCount(child) })
  counts.set(node, count)
  return count
}
