import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import { handleListEnter, insertSoftBreak, editorBeforeInput } from '@yumo/editor-core/listEnter.ts'
import { clearTaskDeleteIntent, consumeInferredTaskEnter, taskDOMKeyDown } from '@yumo/editor-core/taskKeys.ts'

import { pasteBookmark } from './bookmarkCard'
import { markdownPasteSlice } from './editorMarkdownPaste'

/** Desktop-only keyboard conventions, shared by notes and memos. */
export const EditorKeyboard = Extension.create({
  name: 'desktopKeyboard',
  addOptions: () => ({ bookmarkPaste: false }),
  priority: 1200,
  addKeyboardShortcuts() {
    return {
      Enter: () => consumeInferredTaskEnter(this.editor.view) || handleListEnter(this.editor),
      'Shift-Enter': () => insertSoftBreak(this.editor),
      Tab: () => {
        if (!this.editor.isEditable || this.editor.view.composing) return false
        // Lists, tables and code blocks keep their own navigation/indent commands.
        if (['table','bulletList','orderedList','taskList','codeBlock'].some(n => this.editor.isActive(n))) return false
        return this.editor.commands.insertContent('\t')
      },
    }
  },
  addProseMirrorPlugins() {
    const { bookmarkPaste } = this.options
    let plainPasteUntil = 0
    return [new Plugin({props: {
      handleDOMEvents: {
        compositionstart(view) {
          clearTaskDeleteIntent(view)
          return false
        },
        beforeinput: (view, event) => {
          // WebKit may delete provisional text at a task or table boundary.
          // Leave that deletion to the IME, including non-cancelable events.
          if (view.composing || event.isComposing) return false
          return editorBeforeInput(this.editor, view, event)
        },
        keydown: taskDOMKeyDown,
      },
      handleKeyDown(_view, event) {
        plainPasteUntil = (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'v' ? Date.now() + 1500 : 0
        return false // Let the browser deliver clipboard data through the paste event.
      },
      handlePaste(view, event) {
        if (!view.editable || view.composing) return false
        const clipboard = event.clipboardData
        const explicitPlain = plainPasteUntil > 0 && Date.now() <= plainPasteUntil
        plainPasteUntil = 0
        // Native paste-as-plain-text actions can deliver only text/plain without
        // a DOM keydown. Do not inherit active marks for those clipboard payloads.
        const plainOnly = clipboard?.types.includes('text/plain') && !clipboard.types.includes('text/html') && !clipboard.files?.length
        if (clipboard?.files?.length && !explicitPlain) return false
        const text = clipboard?.getData('text/plain').replace(/\r\n?/g, '\n')
        if (text === undefined) return false
        const {schema, selection} = view.state
        if (bookmarkPaste && !explicitPlain && pasteBookmark(view, text)) return true
        const markdown = !explicitPlain && !selection.$from.parent.type.spec.code
          ? markdownPasteSlice(text, schema, view.dom.ownerDocument) : null
        // Cmd/Ctrl+V often includes both plain text and an HTML wrapper. Detect
        // Markdown before handing non-Markdown rich content to the normal path.
        if (!markdown && !explicitPlain && !plainOnly) return false
        const fragment = selection.$from.parent.type.spec.code
          ? (text ? Fragment.from(schema.text(text)) : Fragment.empty)
          : Fragment.fromArray(text.split('\n').map(line => schema.nodes.paragraph.create(null, line ? schema.text(line) : undefined)))
        const slice = markdown ?? new Slice(fragment, selection.$from.parent.type.spec.code ? 0 : 1, selection.$from.parent.type.spec.code ? 0 : 1)
        // Already parsed (or explicitly plain): do not run Tiptap's inline paste rules again.
        view.dispatch(closeHistory(view.state.tr.replaceSelection(slice).setStoredMarks([]).setMeta('paste', true)).scrollIntoView())
        view.dispatch(closeHistory(view.state.tr))
        return true
      },
    }})]
  },
})
