import { ReplaceStep } from '@tiptap/pm/transform'
import { Extension } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import type { ResolvedPos } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'

export function isAfterSoftBreak(position: ResolvedPos): boolean {
  const { parent, parentOffset } = position
  if (parent.type.spec.code) return parent.textContent.slice(0, parentOffset).includes('\n')
  let found = false
  parent.forEach((node, offset) => {
    if (offset < parentOffset && node.type.name === 'hardBreak') found = true
  })
  return found
}

function softBreakCaretRect(view: EditorView, position: ResolvedPos) {
  if (position.parentOffset === position.parent.content.size && position.nodeBefore?.type.name === 'hardBreak') {
    // ProseMirror renders an extra BR for the empty visual line. Read that line
    // directly instead of falling back to the end of the preceding text run.
    const block = view.nodeDOM(position.before())
    const line = block instanceof Element ? block.lastElementChild : null
    if (line?.matches('br.ProseMirror-trailingBreak')) {
      const rect = line.getBoundingClientRect()
      if (rect.height > 0) return rect
    }
  }
  return view.coordsAtPos(position.pos)
}

/** WebKit paints an oversized native caret after a soft break (WebKit #287429).
 * Keep the soft-break paint separate from nested composition selection repair.
 */
export const EditorCaret = Extension.create({
  name: 'desktopSoftBreakCaret',
  addProseMirrorPlugins() {
    if (typeof ResizeObserver === 'undefined' || !/AppleWebKit/.test(navigator.userAgent) || /Chrome|Chromium|Edg\//.test(navigator.userAgent)) return []
    return [new Plugin({
      // WebKit can report offset zero after shortening marked text inside
      // a nested paragraph. Only correct that same-block composition edit.
      appendTransaction(transactions, before, after) {
        const [tr] = transactions
        if (transactions.length !== 1 || !tr.getMeta('composition') || tr.steps.length !== 1) return null
        const [step] = tr.steps
        const { $head } = before.selection
        const next = after.selection
        if (!(step instanceof ReplaceStep) || !(before.selection instanceof TextSelection) ||
            !(next instanceof TextSelection) || !next.empty || next.$head.parentOffset !== 0 ||
            $head.depth < 2 || $head.parent.type.name !== 'paragraph' || $head.start() !== next.from ||
            step.from <= $head.start() || step.to !== before.selection.to || step.to > $head.end() ||
            step.from === step.to || step.slice.size > step.to - step.from ||
            step.slice.openStart || step.slice.openEnd || step.slice.content.content.some(node => !node.isText)) return null
        const end = step.from + step.slice.size
        return after.tr.setSelection(TextSelection.create(after.doc, end))
      },
      view(view) {
        const doc = view.dom.ownerDocument
        const win = doc.defaultView!
        const caret = doc.createElement('span')
        caret.className = 'editor-soft-break-caret'
        caret.textContent = '\u200b'
        caret.setAttribute('aria-hidden', 'true')
        doc.body.append(caret)
        let frame = 0
        let composing = false
        const hide = () => {
          caret.hidden = true
          view.dom.classList.remove('editor-soft-break-caret-visible')
        }
        const draw = () => {
          frame = 0
          hide()
          const { selection } = view.state
          if (!view.editable || !view.hasFocus() || !doc.hasFocus() || composing || view.composing ||
            !(selection instanceof TextSelection) || !selection.empty ||
            !isAfterSoftBreak(selection.$from)) return

          const point = view.domAtPos(selection.from)
          const element = point.node instanceof Element ? point.node : point.node.parentElement!
          const style = win.getComputedStyle(element)
          const rect = softBreakCaretRect(view, selection.$from)
          // Safari may leave the computed font shorthand empty. Copy longhands
          // so headings, small memo text and monospace code keep their own metrics.
          caret.style.fontFamily = style.fontFamily
          caret.style.fontSize = style.fontSize
          caret.style.fontWeight = style.fontWeight
          caret.style.fontStyle = style.fontStyle
          caret.style.lineHeight = 'normal'
          caret.style.color = style.color
          caret.hidden = false
          const height = caret.getBoundingClientRect().height
          const top = rect.top + (rect.bottom - rect.top - height) / 2
          // Fixed paint follows scrolling but must stay inside every clipping ancestor.
          let leftClip = 0, topClip = 0, rightClip = win.innerWidth, bottomClip = win.innerHeight
          for (let parent: HTMLElement | null = element as HTMLElement; parent; parent = parent.parentElement) {
            const css = win.getComputedStyle(parent)
            const bounds = parent.getBoundingClientRect()
            if (/auto|scroll|hidden|clip/.test(css.overflowX)) {
              leftClip = Math.max(leftClip, bounds.left)
              rightClip = Math.min(rightClip, bounds.right)
            }
            if (/auto|scroll|hidden|clip/.test(css.overflowY)) {
              topClip = Math.max(topClip, bounds.top)
              bottomClip = Math.min(bottomClip, bounds.bottom)
            }
          }
          if (rect.left < leftClip || rect.left >= rightClip || top < topClip || top + height > bottomClip) return hide()
          caret.style.left = `${rect.left}px`
          caret.style.top = `${top}px`
          view.dom.classList.add('editor-soft-break-caret-visible')
        }
        const schedule = () => { if (!frame) frame = win.requestAnimationFrame(draw) }
        const startComposition = () => { composing = true; hide() }
        const endComposition = () => { composing = false; schedule() }
        view.dom.addEventListener('focus', schedule)
        view.dom.addEventListener('blur', hide)
        view.dom.addEventListener('compositionstart', startComposition)
        view.dom.addEventListener('compositionend', endComposition)
        doc.addEventListener('scroll', schedule, true)
        win.addEventListener('resize', schedule)
        win.addEventListener('blur', hide)
        win.addEventListener('focus', schedule)
        const resize = new ResizeObserver(schedule)
        resize.observe(view.dom)
        hide()
        return {
          update: schedule,
          destroy() {
            win.cancelAnimationFrame(frame)
            resize.disconnect()
            view.dom.removeEventListener('focus', schedule)
            view.dom.removeEventListener('blur', hide)
            view.dom.removeEventListener('compositionstart', startComposition)
            view.dom.removeEventListener('compositionend', endComposition)
            doc.removeEventListener('scroll', schedule, true)
            win.removeEventListener('resize', schedule)
            win.removeEventListener('blur', hide)
            win.removeEventListener('focus', schedule)
            hide()
            caret.remove()
          },
        }
      },
    })]
  },
})
