/// <reference lib="es2022.intl" />
import { Extension } from '@tiptap/core'
import { cardPointer } from './editorCardPointer'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { clearTaskDeleteIntent } from '@yumo/editor-core/taskKeys.ts'
import { atBoundary, beforeTable, BlockBoundarySelection } from './editorBlockSelection'
export { BlockBoundarySelection as TableBoundarySelection } from './editorBlockSelection'

function commit(view: EditorView, tr: ReturnType<typeof closeHistory>) {
  clearTaskDeleteIntent(view)
  view.dispatch(closeHistory(tr).scrollIntoView())
  view.dispatch(closeHistory(view.state.tr))
  return true
}

function deleteBoundary(view: EditorView, backward: boolean) {
  if (!view.editable || view.composing) return false
  const { state } = view, { selection } = state, { $from } = selection
  if (selection instanceof BlockBoundarySelection && beforeTable($from)) {
    const previous = $from.nodeBefore
    // Both delete keys at this boundary act on preceding content, never cells.
    if (!previous) return true
    const start = $from.pos - previous.nodeSize, tr = state.tr
    if (!previous.isTextblock) {
      view.dispatch(tr.setSelection(NodeSelection.create(state.doc, start)))
      return true
    }
    if (!previous.content.size) tr.delete(start, $from.pos)
    else {
      const last = previous.lastChild!, end = $from.pos - 1
      // Delete one grapheme, preserving emoji, combining marks and inline atoms.
      const segments = last.isText ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(last.text!)) : []
      const size = last.isText ? last.text!.length - segments[segments.length - 1].index : last.nodeSize
      tr.delete(end - size, end)
    }
    tr.setSelection(new BlockBoundarySelection(tr.doc.resolve(tr.mapping.map($from.pos))))
    return commit(view, tr)
  }
  // Nested blocks, intentional spaces and hard breaks keep their own semantics.
  if (!(selection instanceof TextSelection) || !selection.empty || $from.depth !== 1 || $from.parent.content.size) return false
  if ($from.index(0) !== 0) {
    // Joining into a collapsed blank would immediately expand it again.
    if (!backward || $from.parent.type.name !== 'paragraph') return false
    const start = $from.before(), previous = state.doc.resolve(start).nodeBefore
    const next = state.doc.nodeAt($from.after())
    if (!previous || previous.content.size || !next?.isTextblock) return false
    const dom = view.nodeDOM(start - previous.nodeSize)
    if (!(dom instanceof Element) || !dom.classList.contains('editor-empty-spacer')) return false
    const tr = state.tr.delete(start, $from.after())
    tr.setSelection(TextSelection.create(tr.doc, start + 1))
    return commit(view, tr)
  }
  if (state.doc.childCount === 1 && $from.parent.type.name === 'paragraph') return true
  const tr = state.tr.delete(0, $from.parent.nodeSize)
  const $start = tr.doc.resolve(0)
  tr.setSelection(atBoundary($start) ? new BlockBoundarySelection($start) : Selection.atStart(tr.doc))
  return commit(view, tr)
}

function arrow(view: EditorView, key: string) {
  if (!view.editable || view.composing) return false
  const { state } = view, { selection } = state
  const backwards = key === 'ArrowLeft' || key === 'ArrowUp'
  const setBoundary = (pos: number) => {
    view.dispatch(state.tr.setSelection(new BlockBoundarySelection(state.doc.resolve(pos))).scrollIntoView())
    return true
  }
  if (selection instanceof NodeSelection && selection.node.type.name === 'yuCard' && key === 'ArrowRight') return setBoundary(selection.to)
  if (selection instanceof BlockBoundarySelection) {
    if (key === 'ArrowLeft' && selection.$from.nodeBefore?.type.name === 'yuCard') {
      view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, selection.from - selection.$from.nodeBefore.nodeSize)))
      return true
    }
    const next = Selection.findFrom(selection.$from, backwards ? -1 : 1, true)
    if (next) view.dispatch(state.tr.setSelection(next).scrollIntoView())
    return true
  }
  if (!(selection instanceof TextSelection) || !selection.empty) return false
  const { $from } = selection
  if (backwards) {
    if ($from.parentOffset !== 0) return false
    if (key === 'ArrowLeft' && $from.depth && $from.doc.resolve($from.before()).nodeBefore?.type.name === 'yuCard') return setBoundary($from.before())
    for (let depth = $from.depth; depth > 0; depth--) {
      if ($from.index(depth - 1) !== 0) return false
      if ($from.node(depth - 1).type.name === 'table') return setBoundary($from.before(depth - 1))
    }
  } else if ($from.parentOffset === $from.parent.content.size) {
    const end = $from.after()
    if (state.doc.nodeAt(end)?.type.name === 'table' && (key === 'ArrowRight' || view.endOfTextblock('down'))) return setBoundary(end)
  }
  return false
}

function prepareInput(view: EditorView, text?: string) {
  const { state } = view, { selection } = state
  if (!view.editable || !(selection instanceof GapCursor)) return false
  if (!atBoundary(selection.$from)) return false
  // Reuse the following paragraph, including any suffix split by insertion.
  const { nodeBefore, nodeAfter } = selection.$from
  const tr = state.tr
  if (nodeBefore?.type.name !== 'yuCard' || nodeAfter?.type.name !== 'paragraph') {
    tr.insert(selection.from, state.schema.nodes.paragraph.create())
  }
  tr.setSelection(TextSelection.create(tr.doc, selection.from + 1))
  if (text) tr.insertText(text)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

export const EditorBlockBoundary = Extension.create({
  name: 'desktopBlockBoundary',
  priority: 1300,
  addKeyboardShortcuts() {
    return Object.fromEntries([
      ...['Backspace', 'Delete'].map(key => [key, () => deleteBoundary(this.editor.view, key === 'Backspace')]),
      ...['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map(key => [key, () => arrow(this.editor.view, key)]),
    ])
  },
  addProseMirrorPlugins() {
    return [new Plugin({ view: cardPointer, props: {
      handleTextInput(view, _from, _to, text) {
        return prepareInput(view, text)
      },
      handleDOMEvents: {
        compositionstart(view) {
          // WebKit starts composition at the DOM selection, which otherwise
          // points inside the first cell. Move it before native composition
          // begins; waiting for insertCompositionText is already too late.
          prepareInput(view)
          return false
        },
        beforeinput(view, raw) {
          const event = raw as InputEvent
          if (event.inputType === 'insertCompositionText') { prepareInput(view); return false }
          if (event.cancelable && !event.isComposing && !view.composing && ['insertText', 'insertParagraph', 'insertLineBreak'].includes(event.inputType)) {
            if (event.inputType === 'insertText' && event.data == null) return false
            if (!prepareInput(view, event.inputType === 'insertText' ? event.data ?? undefined : undefined)) return false
            event.preventDefault(); return true
          }
          if (!event.cancelable || event.isComposing || !['deleteContentBackward', 'deleteContentForward'].includes(event.inputType)) return false
          if (!deleteBoundary(view, event.inputType === 'deleteContentBackward')) return false
          event.preventDefault(); return true
        },
        mousedown(view, raw) {
          const event = raw as MouseEvent
          if (!view.editable || view.composing || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
          for (const table of view.dom.querySelectorAll('table')) {
            const rect = table.getBoundingClientRect()
            const above = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top - 6 && event.clientY <= rect.top + 2
            const beside = event.clientX >= rect.left - 14 && event.clientX <= rect.left + 2 && event.clientY >= rect.top && event.clientY <= Math.min(rect.bottom, rect.top + 30)
            if (!above && !beside) continue
            const $pos = view.state.doc.resolve(view.posAtDOM(table, 0))
            for (let depth = $pos.depth; depth > 0; depth--) if ($pos.node(depth).type.name === 'table') {
              view.dispatch(view.state.tr.setSelection(new BlockBoundarySelection(view.state.doc.resolve($pos.before(depth)))))
              view.focus(); event.preventDefault(); return true
            }
          }
          return false
        },
      },
    } })]
  },
})
