import type { Editor } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { Selection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { operableBlockTypes } from '@yumo/core/domain/blockAddress.ts';
import { createBlockId } from './blockIdentity';

export type BlockAction = 'blockInsertBefore' | 'blockInsertAfter' | 'blockDuplicate' | 'blockDelete' | 'blockMoveUp' | 'blockMoveDown' | 'blockConvert' | 'blockMove';
export type BlockTarget = { id: string; node: PMNode; pos: number; parent: PMNode; parentPos: number; index: number };
export const blockNames: Record<string, string> = { paragraph: '段落', heading: '标题', blockquote: '引用', codeBlock: '代码块', image: '图片', horizontalRule: '分隔线', bulletList: '项目列表', orderedList: '有序列表', taskList: '待办列表', listItem: '列表项', taskItem: '待办项', table: '表格', documentLink: '文档链接', documentEmbed: '文档引用' };

export function locateBlock(state: EditorState, id: string): BlockTarget | null {
  let found: BlockTarget | null = null, count = 0;
  state.doc.descendants((node, pos) => {
    if (node.attrs.id !== id) return;
    count++;
    if (!operableBlockTypes.has(node.type.name)) return;
    const $pos = state.doc.resolve(pos);
    found = { id, node, pos, parent: $pos.parent, parentPos: $pos.start(), index: $pos.index() };
  });
  return count === 1 ? found : null;
}

export function blockAtPosition(state: EditorState, position = state.selection.from): BlockTarget | null {
  const $pos = state.doc.resolve(Math.max(0, Math.min(position, state.doc.content.size)));
  const candidates: PMNode[] = [];
  const at = state.doc.nodeAt($pos.pos);
  if (at && operableBlockTypes.has(at.type.name)) candidates.push(at);
  for (let depth = $pos.depth; depth > 0; depth--) candidates.push($pos.node(depth));
  // A cell's paragraph must not be moved out of its table accidentally.
  const preferred = candidates.find(n => n.type.name === 'table')
    ?? candidates.find(n => ['listItem', 'taskItem'].includes(n.type.name))
    ?? candidates.find(n => operableBlockTypes.has(n.type.name));
  return typeof preferred?.attrs.id === 'string' ? locateBlock(state, preferred.attrs.id) : null;
}

function duplicate(node: PMNode): PMNode {
  if (node.isText) return node;
  const children: PMNode[] = [];
  node.forEach(child => children.push(duplicate(child)));
  return node.type.create({ ...node.attrs, ...('id' in node.attrs ? { id: createBlockId() } : {}) }, children, node.marks);
}

function blankSibling(state: EditorState, target: BlockTarget): PMNode | null {
  const paragraph = state.schema.nodes.paragraph.create({ id: createBlockId() });
  return ['listItem', 'taskItem'].includes(target.node.type.name)
    ? target.node.type.createAndFill({ id: createBlockId(), ...(target.node.type.name === 'taskItem' ? { checked: false } : {}) }, paragraph)
    : paragraph;
}

/** Pure transaction builder; false means the schema or current location forbids it. */
export function blockTransaction(state: EditorState, action: BlockAction, id: string, value?: string): Transaction | null {
  if (!['blockInsertBefore', 'blockInsertAfter', 'blockDuplicate', 'blockDelete', 'blockMoveUp', 'blockMoveDown', 'blockConvert', 'blockMove'].includes(action)) return null;
  const target = locateBlock(state, id);
  if (!target) return null;
  const { node, pos, parent, parentPos, index } = target;
  const tr = state.tr;
  let selected = pos;
  if (action === 'blockDuplicate' || action === 'blockInsertBefore' || action === 'blockInsertAfter') {
    const added = action === 'blockDuplicate' ? duplicate(node) : blankSibling(state, target);
    const offset = action === 'blockInsertBefore' ? index : index + 1;
    if (!added || !parent.canReplace(offset, offset, Fragment.from(added))) return null;
    selected = action === 'blockInsertBefore' ? pos : pos + node.nodeSize;
    tr.insert(selected, added);
  } else if (action === 'blockDelete') {
    if (parent.canReplace(index, index + 1)) tr.delete(pos, pos + node.nodeSize);
    else {
      // A document/cell/list must retain a legal editable child.
      const replacement = blankSibling(state, target);
      if (!replacement || !parent.canReplace(index, index + 1, Fragment.from(replacement))) return null;
      tr.replaceWith(pos, pos + node.nodeSize, replacement);
    }
  } else if (action === 'blockConvert') {
    if (!['paragraph', 'heading', 'codeBlock'].includes(node.type.name)) return null;
    const name = value === 'h1' || value === 'h2' ? 'heading' : value;
    if (!name || !['paragraph', 'heading', 'codeBlock'].includes(name)) return null;
    const type = state.schema.nodes[name];
    if (!type || (name === 'codeBlock' && node.content.content.some(child => !child.isText))) return null;
    const content = name === 'codeBlock' ? Fragment.fromArray(node.content.content.map(child => child.mark([]))) : node.content;
    const changed = type.create({ id, ...(name === 'heading' ? { level: value === 'h2' ? 2 : 1 } : {}) }, content);
    if (!changed.type.validContent(changed.content) || !parent.canReplace(index, index + 1, Fragment.from(changed))) return null;
    tr.replaceWith(pos, pos + node.nodeSize, changed);
  } else {
    let destination = action === 'blockMoveUp' ? index - 1 : index + 1;
    if (action === 'blockMove') {
      const other = value ? locateBlock(state, value) : null;
      if (!other || other.parentPos !== parentPos || other.parent !== parent) return null;
      destination = other.index;
    }
    if (destination < 0 || destination >= parent.childCount || destination === index) return null;
    const children: PMNode[] = []; parent.forEach(child => children.push(child));
    children.splice(index, 1); children.splice(destination, 0, node);
    const replacement = Fragment.fromArray(children);
    if (!parent.type.validContent(replacement)) return null;
    // Replace only the affected sibling span, preserving unrelated selections/maps.
    const low = Math.min(index, destination), high = Math.max(index, destination);
    let start = parentPos, end = parentPos;
    for (let i = 0; i < parent.childCount; i++) { if (i < low) start += parent.child(i).nodeSize; if (i <= high) end += parent.child(i).nodeSize; }
    tr.replaceWith(start, end, children.slice(low, high + 1));
    selected = parentPos + children.slice(0, destination).reduce((total, child) => total + child.nodeSize, 0);
  }
  if (!tr.docChanged) return null;
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(selected + 1, tr.doc.content.size))));
  return closeHistory(tr).scrollIntoView();
}

export function executeBlockCommand(editor: Editor, action: BlockAction, blockId: string, value?: string) {
  if (!editor.isEditable) throw new Error('当前正文不可编辑');
  if (editor.view.composing) throw new Error('请先确认当前输入的候选词');
  if (!locateBlock(editor.state, blockId)) throw new Error('内容块已变化，请重新选择');
  const tr = blockTransaction(editor.state, action, blockId, value);
  if (!tr) throw new Error('此位置不支持该操作');
  editor.view.dispatch(tr);
  // Separate subsequent typing from this explicit block operation too.
  editor.view.dispatch(closeHistory(editor.state.tr));
  editor.view.focus();
}
