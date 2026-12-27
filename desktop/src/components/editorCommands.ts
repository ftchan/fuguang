import type { EditorView } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { findWrapping } from '@tiptap/pm/transform'
import { executeEditorCommand as execute } from '@yumo/editor-core/commands.ts'

// Keep the native selection while pressing a tool. Otherwise Tiptap has to
// refocus the editor on click and may scroll back to an off-screen caret.
export function keepToolbarSelection(event: React.MouseEvent<HTMLDivElement>) {
  if (event.button !== 0 || !(event.target instanceof Element)) return
  const button = event.target.closest('button.tool-button')
  // Popover inputs and actions can bubble through this toolbar via a portal.
  if (button && event.currentTarget.contains(button)) event.preventDefault()
}

/** Each toolbar operation is a separate undo step, even when clicked rapidly. */
export const executeEditorCommand: typeof execute = (editor, request, assets) => {
  if (request.action === 'undo' || request.action === 'redo') return execute(editor, request, assets)
  editor.view.dispatch(closeHistory(editor.state.tr))
  try {
    if (request.action === 'blockquote' && editor.isEditable && !editor.view.composing) {
      let chain = editor.chain().focus()
      if (request.from !== undefined && request.to !== undefined) chain = chain.setTextSelection({from: request.from, to: request.to})
      const applied = chain.command(({tr, commands, dispatch}) => {
        if (commands.toggleBlockquote()) return true
        // A list item's first child must remain a paragraph. Quote the containing
        // list when wrapping that paragraph would violate its schema.
        const {$from, $to} = tr.selection
        for (let depth = $from.sharedDepth($to.pos); depth >= 0; depth--) {
          const range = $from.blockRange($to, node => node === $from.node(depth))
          const wrapping = range && findWrapping(range, editor.schema.nodes.blockquote)
          if (range && wrapping) {
            if (dispatch) tr.wrap(range, wrapping).scrollIntoView()
            return true
          }
        }
        return false
      }).run()
      if (!applied) throw new Error('当前位置无法执行此操作，请先选择对应的内容')
    } else execute(editor, request.action === 'codeBlock' && !request.value?.trim() && !editor.isActive('codeBlock') ? { ...request, value: 'auto' } : request, assets)
  } finally {
    editor.view.dispatch(closeHistory(editor.state.tr))
  }
}

// Block formatting commands request scrollIntoView even when the editor never
// lost focus. Only consume that request during the synchronous toolbar command.
const formattingViews = new WeakSet<EditorView>()
export const handleToolbarScroll = (view: EditorView) => formattingViews.has(view)

export const executeToolbarCommand: typeof execute = (editor, request, assets) => {
  if (!['heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock'].includes(request.action))
    return executeEditorCommand(editor, request, assets)
  const view = editor.view
  formattingViews.add(view)
  try {
    return executeEditorCommand(editor, request, assets)
  } finally {
    formattingViews.delete(view)
  }
}
