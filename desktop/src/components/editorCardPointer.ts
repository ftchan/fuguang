import { BlockBoundarySelection } from './editorBlockSelection'
import { TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

// NodeViews can consume button/link events before ProseMirror sees them.
// Reserve thin edges for placing the caret without opening the card.
function hit(view: EditorView, event: MouseEvent) {
  if (!view.editable || view.composing || event.button || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
  const target = event.target as Element
  let card = target.closest<HTMLElement>('.yu-inline,.yu-card,.yu-callout,details,[data-columns]')
  // The unoccupied part of a block card's row belongs to the card too.
  if (!card && target.matches('.ProseMirror,blockquote,li,td,th,[data-column]')) {
    for (const child of target.children) {
      if (!(child instanceof HTMLElement) || !child.matches('.yu-card')) continue
      const box = child.getBoundingClientRect()
      if (event.clientY >= box.top && event.clientY < box.bottom && event.clientX >= box.right) {
        card = child
        break
      }
    }
  }
  if (!card || !card.parentNode || target.closest('button:not(.mind-open),input,textarea')) return
  const inline = card.matches('.yu-inline')
  const block = card.matches('.yu-card')
  const rect = card.getBoundingClientRect()
  const x = event.clientX - rect.left, y = event.clientY - rect.top
  const edge = inline ? Math.min(5, rect.width / 4) : block ? 9 : 3
  const before = x <= edge || (!inline && y <= 3 && x < rect.width - edge)
  const after = x >= rect.width - edge || (!inline && y >= rect.height - 3)
  const status = inline && card.dataset.kind === 'status'
  if (!before && !after && !status) return
  // Inner text, links and controls inside editable containers stay native.
  if (!inline && !block && card !== target && !card.matches('[data-columns]')) return
  const pos = view.posAtDOM(card.parentNode, Array.prototype.indexOf.call(card.parentNode.childNodes, card))
  const node = view.state.doc.nodeAt(pos)
  if (!node || view.nodeDOM(pos) !== card) return
  return { pos, node, before, edit: status && !before && !after }
}

export function cardPointer(view: EditorView) {
  const down = (event: MouseEvent) => {
    const point = hit(view, event)
    if (!point) return
    const { pos, node, before } = point
    const { doc, tr } = view.state
    const boundary = doc.resolve(before ? pos : pos + node.nodeSize)
    const adjacent = before ? boundary.nodeBefore : boundary.nodeAfter
    const selection = node.isInline ? TextSelection.create(doc, boundary.pos)
      : node.type.name === 'yuCard' && !before ? new BlockBoundarySelection(boundary)
      : adjacent?.isTextblock ? TextSelection.create(doc, boundary.pos + (before ? -1 : 1))
      : new BlockBoundarySelection(boundary)
    event.preventDefault()
    event.stopPropagation()
    view.dispatch(tr.setSelection(selection))
    view.focus()
  }
  const click = (event: MouseEvent) => {
    if (!event.detail) return // keyboard activation
    const point = hit(view, event)
    if (!point || point.edit) return
    event.preventDefault()
    event.stopPropagation()
  }
  // Move only the gap cursor paint. Its DOM anchor stays between the blocks.
  let observed: HTMLElement | null = null
  const align = () => {
    const gap = observed?.nextElementSibling
    if (!observed || !(gap instanceof HTMLElement) || !gap.matches('.ProseMirror-gapcursor')) return
    const card = observed.getBoundingClientRect(), anchor = gap.getBoundingClientRect()
    gap.style.setProperty('--card-caret-x', (card.right - anchor.left + 3) + 'px')
    gap.style.setProperty('--card-caret-y', (card.top + card.height / 2 - anchor.top) + 'px')
  }
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(align) : null
  const update = () => {
    const { selection } = view.state
    const prev = selection.$from.nodeBefore
    const card = selection instanceof BlockBoundarySelection && prev?.type.name === 'yuCard'
      ? view.nodeDOM(selection.from - prev.nodeSize) : null
    if (observed !== card) {
      observer?.disconnect()
      observed = card instanceof HTMLElement ? card : null
      if (observed) observer?.observe(observed)
    }
    if (observed) align()
  }
  update()
  view.dom.addEventListener('mousedown', down, true)
  view.dom.addEventListener('click', click, true)
  return {
    update,
    destroy() {
      observer?.disconnect()
      view.dom.removeEventListener('mousedown', down, true)
      view.dom.removeEventListener('click', click, true)
    },
  }
}
