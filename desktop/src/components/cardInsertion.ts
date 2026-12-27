import type { Transaction } from "@tiptap/pm/state"
import { TextSelection } from "@tiptap/pm/state"
import { createBlockId } from "@yumo/editor-core/blockIdentity.ts"

// Fitting a block can split the current paragraph. Keep its suffix and move
// the caret there in the same history step, even at the end of the document.
export function insertCard(tr: Transaction, attrs: Record<string, unknown>) {
  const { yuCard, paragraph } = tr.doc.type.schema.nodes
  const card = yuCard.create({ ...attrs, id: createBlockId() })
  tr.replaceSelectionWith(card, false)
  let end = -1
  tr.doc.descendants((node, pos) => {
    if (node === card) end = pos + node.nodeSize
    return end < 0
  })
  if (end < 0) return null
  if (tr.doc.nodeAt(end)?.type !== paragraph) tr.insert(end, paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, end + 1)).setStoredMarks([]).scrollIntoView()
  return card
}
