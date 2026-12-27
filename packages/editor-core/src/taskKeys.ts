import { tableBackspace } from './tableEditing';
import type { EditorView } from '@tiptap/pm/view';
import { Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { liftListItem } from '@tiptap/pm/schema-list';

/** List Enter is handled by listEnter.ts. Backspace at its start removes the list indent. */
export function taskKey(state: EditorState, key: string, dispatch: (tr: Transaction) => void): boolean {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type.name !== 'paragraph' || $from.depth < 2 || $from.node(-1).type.name !== 'taskItem') return false;
  if (key === 'Backspace' && $from.parentOffset === 0 && $from.index(-1) === 0) {
    const itemDepth = $from.depth - 1;
    // Deleting a trailing/inner empty checkbox removes its row, then returns
    // the caret to the preceding item instead of leaving an empty paragraph.
    if ($from.parent.content.size === 0 && $from.node(-1).childCount === 1 && $from.index(itemDepth - 1) > 0) {
      const start = $from.before(itemDepth), end = $from.after(itemDepth);
      const tr = state.tr.delete(start, end);
      dispatch(tr.setSelection(Selection.near(tr.doc.resolve(start), -1)).scrollIntoView());
      return true;
    }
    // A nested lift alone keeps a checkbox at the parent level. Continue
    // lifting the same item until its text is an ordinary paragraph.
    let next = state;
    const steps: Transaction[] = [];
    while (next.selection.$from.depth >= 2 && next.selection.$from.node(-1).type.name === 'taskItem') {
      if (!liftListItem([state.schema.nodes.taskItem])(next, tr => { steps.push(tr); next = next.apply(tr); })) break;
    }
    if (!steps.length) return false;
    const tr = state.tr;
    for (const step of steps) for (const operation of step.steps) tr.step(operation);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, next.selection.from, next.selection.to)).scrollIntoView());
    return true;
  }
  return false;
}

function editorKey(state: EditorState, key: string, dispatch: (tr: Transaction) => void) {
  return (key === 'Backspace' && tableBackspace(state, dispatch)) || taskKey(state, key, dispatch);
}

type DeleteIntent = { before: EditorState; handled: boolean; expires: number };
const deletions = new WeakMap<EditorView, DeleteIntent>();

export function clearTaskDeleteIntent(view: EditorView) { deletions.delete(view); }

/** Keep inferred IME Enter separate from an explicit keyboard/beforeinput action. */
export function consumeInferredTaskEnter(view: EditorView): boolean {
  if (!view.editable) return false;
  const intent = deletions.get(view);
  if (!intent || Date.now() > intent.expires) return false;
  if (!intent.handled && view.state.doc.eq(intent.before.doc) && view.state.selection.eq(intent.before.selection)) {
    intent.handled = editorKey(view.state, 'Backspace', tr => view.dispatch(tr));
  }
  view.dispatch(view.state.tr);
  return true;
}

/** DOM keydown is a real input event; ProseMirror's inferred keys bypass it. */
export function taskDOMKeyDown(view: EditorView, event: Event): boolean {
  const input = event as KeyboardEvent, key = input.key ?? '';
  if (key === 'Enter' || key === 'Backspace' || input.keyCode === 13 || input.keyCode === 8 || key.length === 1) deletions.delete(view);
  return false;
}

export function taskEditorKey(view: EditorView, key: string): boolean {
  if (!view.editable) return false;
  const intent = deletions.get(view);
  if (key === 'Enter' && consumeInferredTaskEnter(view)) {
    // Android DOM reconciliation can synthesize Enter after a delete. Consume
    // that inferred key, but apply the original deletion at most once.
    return true;
  }
  if (key === 'Backspace') {
    if (intent?.handled && Date.now() <= intent.expires) return true;
    const deletion = { before: view.state, handled: false, expires: Date.now() + 250 };
    deletions.set(view, deletion);
    deletion.handled = editorKey(view.state, key, tr => view.dispatch(tr));
    return deletion.handled;
  }
  return editorKey(view.state, key, tr => view.dispatch(tr));
}

/** Mobile IMEs may emit beforeinput without a Backspace keydown. */
export function taskBeforeInput(view: EditorView, event: Event): boolean {
  const input = event as InputEvent;
  const key = input.inputType === 'insertParagraph' ? 'Enter'
    : ['deleteContentBackward', 'deleteWordBackward', 'deleteSoftLineBackward'].includes(input.inputType) ? 'Backspace' : '';
  if (!key || !view.editable) {
    if (input.inputType?.startsWith('insert')) deletions.delete(view);
    return false;
  }
  // An explicit insertParagraph means the user really pressed Enter, even
  // immediately after Backspace. Never swallow this legitimate new action.
  if (key === 'Enter') deletions.delete(view);
  const intent: DeleteIntent | undefined = key === 'Backspace'
    ? { before: view.state, handled: false, expires: Date.now() + 250 } : undefined;
  if (intent) deletions.set(view, intent);
  if (!input.cancelable) {
    const before = view.state;
    if (!editorKey(before, key, () => {})) return false;
    setTimeout(() => {
      if (view.isDestroyed || !view.editable || (intent && (deletions.get(view) !== intent || intent.handled)) || !view.state.doc.eq(before.doc) || !view.state.selection.eq(before.selection)) return;
      const handled = editorKey(view.state, key, tr => view.dispatch(tr));
      if (intent) intent.handled = handled;
      if (handled) view.focus();
    }, 50);
    return true;
  }
  const handled = editorKey(view.state, key, tr => view.dispatch(tr));
  if (intent) intent.handled = handled;
  if (!handled) return false;
  event.preventDefault();
  view.focus();
  return true;
}
