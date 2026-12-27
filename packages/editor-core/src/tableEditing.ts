import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/core';
import { createTable } from '@tiptap/extension-table';
import { Plugin, NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

export function tableContext(tr: Transaction, outermost = false, adjacent = true) {
  const { $from } = tr.selection;
  for (let depth = outermost ? 1 : $from.depth; outermost ? depth <= $from.depth : depth > 0; depth += outermost ? 1 : -1) {
    const node = $from.node(depth);
    if (node.type.name === 'table') return { node, pos: $from.before(depth) };
  }
  if ($from.nodeAfter?.type.name === 'table') return { node: $from.nodeAfter, pos: $from.pos };
  if (adjacent && tr.selection.empty && $from.depth && $from.parent.type.name === 'paragraph' && !$from.parent.content.size) {
    const parent = $from.node(-1), index = $from.index(-1);
    const previous = index > 0 ? parent.child(index - 1) : null;
    if (previous?.type.name === 'table') return { node: previous, pos: $from.before() - previous.nodeSize };
    const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
    if (next?.type.name === 'table') return { node: next, pos: $from.after() };
  }
  return undefined;
}

/** Every table needs a real editable exit, including old table-only documents. */
export function ensureTableParagraphs(tr: Transaction) {
  const paragraph = tr.doc.type.schema.nodes.paragraph;
  const positions: number[] = [];
  tr.doc.descendants((node, pos, parent, index) => {
    if (node.type.name !== 'table' || !parent || !parent.canReplaceWith(index + 1, index + 1, paragraph)) return;
    if (index + 1 === parent.childCount || parent.child(index + 1).type !== paragraph) positions.push(pos + node.nodeSize);
  });
  for (const pos of positions.sort((a, b) => b - a)) tr.insert(pos, paragraph.create());
  return tr;
}

export function insertStandaloneTable(tr: Transaction, size: { rows: number; cols: number }) {
  const table = createTable(tr.doc.type.schema, size.rows, size.cols, true);
  const current = tableContext(tr, true, false);
  if (current) {
    // Insert after the outer table, never replace its cells or their selection.
    const end = current.pos + current.node.nodeSize;
    tr.insert(end, [tr.doc.type.schema.nodes.paragraph.create(), table]);
  } else {
    // Inline marks can cause ProseMirror to replace the table with a different
    // node instance, breaking the lookup used to place the caret in its first cell.
    tr.replaceSelectionWith(table, false);
  }
  ensureTableParagraphs(tr);
  let position: number | undefined;
  tr.doc.descendants((node, pos) => { if (node === table) position = pos; });
  if (position === undefined) return false;
  tr.setSelection(TextSelection.create(tr.doc, position + 4)).scrollIntoView();
  return true;
}

export function exitTable(tr: Transaction) {
  const current = tableContext(tr, true);
  if (!current) return false;
  const end = current.pos + current.node.nodeSize;
  if (tr.doc.nodeAt(end)?.type.name !== 'paragraph' || tr.doc.nodeAt(end)!.content.size > 0) tr.insert(end, tr.doc.type.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView();
  return true;
}

export function removeTable(tr: Transaction) {
  const current = tableContext(tr);
  if (!current) return false;
  tr.delete(current.pos, current.pos + current.node.nodeSize);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(current.pos, tr.doc.content.size)), 1)).scrollIntoView();
  return true;
}

export function tableParagraphPlugin(editable: () => boolean) {
  return new Plugin({
    props: {
      decorations(state) {
        const decorations: Decoration[] = [];
        state.doc.descendants((node, pos, parent, index) => {
          if (node.type.name === 'paragraph' && !node.content.size && parent && index > 0 && index + 1 < parent.childCount && parent.child(index - 1).type.name === 'table' && parent.child(index + 1).type.name === 'table') decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'table-gap' }));
        });
        if (state.selection instanceof NodeSelection && state.selection.node.type.name === 'table') decorations.push(Decoration.node(state.selection.from, state.selection.to, { class: 'table-delete-boundary' }));
        return DecorationSet.create(state.doc, decorations);
      },
    },
    appendTransaction(transactions, _oldState, state) {
      if (!editable() || !transactions.some(tr => tr.docChanged)) return null;
      const tr = ensureTableParagraphs(state.tr);
      return tr.docChanged ? tr : null;
    },
  });
}

export function tableBackspace(state: EditorState, dispatch: (tr: Transaction) => void): boolean {
  if (state.selection instanceof NodeSelection && state.selection.node.type.name === 'table') {
    const tr = state.tr;
    if (!removeTable(tr)) return false;
    dispatch(tr); return true;
  }
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parentOffset !== 0) return false;
  for (let depth = $from.depth; depth > 0; depth--) {
    const parent = $from.node(depth - 1), index = $from.index(depth - 1);
    if (index > 0) {
      const previous = parent.child(index - 1);
      if (previous.type.name !== 'table') return false;
      const pos = $from.before(depth) - previous.nodeSize;
      dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)).scrollIntoView());
      return true;
    }
  }
  return false;
}

export function selectTableRange(tr: Transaction, axis: 'row' | 'column', start: number, end: number) {
  const current = tableContext(tr);
  if (!current) return false;
  const map = TableMap.get(current.node), limit = axis === 'row' ? map.height : map.width;
  if (![start, end].every(n => Number.isInteger(n) && n >= 0 && n < limit)) throw new Error('选中的行列已变化，请重新选择');
  const first = Math.min(start, end), last = Math.max(start, end), offset = current.pos + 1;
  const anchor = axis === 'row' ? map.map[first * map.width] : map.map[first];
  const head = axis === 'row' ? map.map[last * map.width + map.width - 1] : map.map[(map.height - 1) * map.width + last];
  const $anchor = tr.doc.resolve(offset + anchor), $head = tr.doc.resolve(offset + head);
  tr.setSelection(axis === 'row' ? CellSelection.rowSelection($anchor, $head) : CellSelection.colSelection($anchor, $head)).scrollIntoView();
  return true;
}

export function clearTableCells(tr: Transaction) {
  const selected = tr.selection;
  if (!(selected instanceof CellSelection)) return false;
  const cells: { pos: number; size: number }[] = [];
  selected.forEachCell((node, pos) => cells.push({ pos, size: node.nodeSize }));
  for (const { pos, size } of cells.sort((a, b) => b.pos - a.pos)) tr.replaceWith(pos + 1, pos + size - 1, tr.doc.type.schema.nodes.paragraph.create());
  return true;
}

export interface TableInfo { rows: number; cols: number; rowStart: number; rowEnd: number; colStart: number; colEnd: number; selection: 'row' | 'column' | 'cells' | 'cell'; canMerge: boolean; canSplit: boolean }
export function tableInfo(editor: Editor): TableInfo | undefined {
  const tr = editor.state.tr, current = tableContext(tr);
  if (!current) return undefined;
  const map = TableMap.get(current.node), selection = tr.selection;
  let rowStart = 0, rowEnd = 0, colStart = 0, colEnd = 0;
  let kind: TableInfo['selection'] = 'cell';
  if (selection instanceof CellSelection) {
    const rect = map.rectBetween(selection.$anchorCell.pos - current.pos - 1, selection.$headCell.pos - current.pos - 1);
    rowStart = rect.top; rowEnd = rect.bottom - 1; colStart = rect.left; colEnd = rect.right - 1;
    kind = selection.isRowSelection() ? 'row' : selection.isColSelection() ? 'column' : 'cells';
  } else {
    for (let depth = selection.$from.depth; depth > 0; depth--) {
      if (['tableCell', 'tableHeader'].includes(selection.$from.node(depth).type.name)) {
        const rect = map.findCell(selection.$from.before(depth) - current.pos - 1);
        rowStart = rect.top; rowEnd = rect.bottom - 1; colStart = rect.left; colEnd = rect.right - 1; break;
      }
    }
  }
  return { rows: map.height, cols: map.width, rowStart, rowEnd, colStart, colEnd, selection: kind, canMerge: editor.can().mergeCells(), canSplit: editor.can().splitCell() };
}
