import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { liftListItem } from '@tiptap/pm/schema-list';
import { clearTaskDeleteIntent, taskBeforeInput } from './taskKeys';

const listNames = ['bulletList', 'orderedList', 'taskList'];

function exitEmptyListItem(editor: Editor) {
  const tr = editor.state.tr;
  while (true) {
    const { $from } = tr.selection;
    let itemName: 'listItem' | 'taskItem' | undefined;
    for (let depth = $from.depth; depth > 0; depth--) {
      const name = $from.node(depth).type.name;
      if (name === 'listItem' || name === 'taskItem') {
        itemName = name;
        break;
      }
    }
    if (!itemName) break;
    const state = EditorState.create({ doc: tr.doc, selection: tr.selection, storedMarks: tr.storedMarks });
    const lifted: Transaction[] = [];
    // TenTap bundles its own NodeType constructor. The array overload uses schema identity across bundles.
    if (!liftListItem([editor.schema.nodes[itemName]])(state, (result) => lifted.push(result))) return false;
    const result = lifted[0];
    result.steps.forEach((step) => tr.step(step));
    tr.setSelection(TextSelection.create(tr.doc, result.selection.from, result.selection.to)).setStoredMarks(
      result.storedMarks,
    );
  }
  // Reuse the existing trailing empty paragraph instead of leaving two blanks.
  const { $from } = tr.selection,
    next = tr.doc.nodeAt($from.after());
  if (next?.type.name === 'paragraph' && !next.content.size) {
    const start = $from.before();
    tr.delete(start, $from.after()).setSelection(TextSelection.create(tr.doc, start + 1));
  }
  editor.view.dispatch(closeHistory(tr).scrollIntoView());
  editor.view.dispatch(closeHistory(editor.state.tr));
  return true;
}

export function handleListEnter(editor: Editor) {
  if (!editor.isEditable || editor.view.composing) return false;
  const { selection } = editor.state,
    { $from } = selection;
  const item = $from.depth > 1 ? $from.node(-1) : null;
  if ($from.parent.type.name !== 'paragraph' || !item || !['listItem', 'taskItem'].includes(item.type.name))
    return false;
  const type = item.type,
    task = type.name === 'taskItem';
  // Only a truly empty item exits. Other blocks, images and intentional spaces
  // in the same item count as content and must remain intact.
  if (selection.empty && item.childCount === 1 && !$from.parent.content.size) return exitEmptyListItem(editor);
  if (selection.empty && !$from.parent.content.size) {
    const added = type.createAndFill(task ? { checked: false } : undefined);
    if (!added) return false;
    const position = $from.after($from.depth - 1);
    const tr = editor.state.tr.insert(position, added);
    editor.view.dispatch(closeHistory(tr.setSelection(TextSelection.create(tr.doc, position + 2))).scrollIntoView());
  } else {
    const attrs = task ? { checked: false } : undefined;
    if (!editor.can().splitListItem(type, attrs)) return false;
    editor
      .chain()
      .command(({ tr }) => {
        closeHistory(tr);
        return true;
      })
      .splitListItem(type, attrs)
      .run();
  }
  editor.view.dispatch(closeHistory(editor.state.tr));
  return true;
}

export function insertSoftBreak(editor: Editor) {
  if (!editor.isEditable || editor.view.composing) return false;
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const type = $from.node(depth).type.name;
    if (listNames.includes(type)) {
      return handleListEnter(editor);
    }
  }
  // A soft line break never copies indentation, including in code blocks.
  return editor.isActive('codeBlock') ? editor.commands.insertContent('\n') : editor.commands.setHardBreak();
}

export function editorBeforeInput(editor: Editor, view: EditorView, event: Event) {
  const input = event as InputEvent;
  if (input.inputType === 'insertLineBreak' || input.inputType === 'insertParagraph') {
    // WebKit may deliver Enter directly. Apply the shortcut's list rule
    // without replacing native noncancelable or composition input.
    if (input.cancelable && !input.isComposing) {
      clearTaskDeleteIntent(view);
      const handled = input.inputType === 'insertLineBreak' ? insertSoftBreak(editor) : handleListEnter(editor);
      if (handled) {
        input.preventDefault();
        return true;
      }
    }
    return false;
  }
  return taskBeforeInput(view, event);
}
