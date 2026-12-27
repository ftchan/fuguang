import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { taskDOMKeyDown } from '@yumo/editor-core/taskKeys.ts';
import { handleListEnter } from '@yumo/editor-core/listEnter.ts';

export * from '@yumo/editor-core/taskKeys.ts';

// Android ProseMirror skips keyCode 13 and some WebView keyboards deliver
// only keydown. Handle an explicit list Enter here before native insertion.
export function mobileKeyDown(editor: Editor, view: EditorView, event: KeyboardEvent) {
  taskDOMKeyDown(view, event);
  if (
    event.key !== 'Enter' || event.keyCode !== 13 || !event.cancelable || event.defaultPrevented ||
    event.isComposing || event.ctrlKey || event.metaKey || event.altKey || !handleListEnter(editor)
  ) return false;
  event.preventDefault();
  return true;
}
