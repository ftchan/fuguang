import { GapCursor } from '@tiptap/pm/gapcursor'
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model'
import { Selection, type SelectionBookmark } from '@tiptap/pm/state'
import type { Mappable } from '@tiptap/pm/transform'

export const beforeTable = ($pos: ResolvedPos) => !$pos.parent.inlineContent && $pos.nodeAfter?.type.name === 'table'

const controls = new Set(['yuCard', 'callout', 'fold', 'columns'])
export const atBoundary = ($pos: ResolvedPos) => beforeTable($pos) || (!$pos.parent.inlineContent &&
  [$pos.nodeBefore, $pos.nodeAfter].some(node => node && controls.has(node.type.name)))

/** Preserve the exact click position through undo even next to an editable block.
 * It is only a selection: no empty paragraph or placeholder is saved in the doc.
 */
export class BlockBoundarySelection extends GapCursor {
  map(doc: ProseMirrorNode, mapping: Mappable): Selection {
    const $pos = doc.resolve(mapping.map(this.head))
    return atBoundary($pos) ? new BlockBoundarySelection($pos) : Selection.near($pos)
  }
  eq(other: Selection) { return other instanceof BlockBoundarySelection && other.head === this.head }
  toJSON() { return { type: 'desktopTableBoundary', pos: this.head } }
  static fromJSON(doc: ProseMirrorNode, json: { pos: number }) {
    if (!Number.isInteger(json.pos)) throw new RangeError('Invalid block boundary position')
    return new BlockBoundarySelection(doc.resolve(json.pos))
  }
  getBookmark(): SelectionBookmark { return new BlockBoundaryBookmark(this.head) }
}
class BlockBoundaryBookmark implements SelectionBookmark {
  constructor(readonly pos: number) {}
  map(mapping: Mappable) { return new BlockBoundaryBookmark(mapping.map(this.pos)) }
  resolve(doc: ProseMirrorNode) {
    const $pos = doc.resolve(Math.max(0, Math.min(this.pos, doc.content.size)))
    return atBoundary($pos) ? new BlockBoundarySelection($pos) : Selection.near($pos)
  }
}
Selection.jsonID('desktopTableBoundary', BlockBoundarySelection)
