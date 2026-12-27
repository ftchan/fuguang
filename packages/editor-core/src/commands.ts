import { applyParagraphStyle, applyTextFormat, colorForPicker } from './textFormat'
import type { FormatState } from './types'
import { parseInternalLink } from '@yumo/core/domain/knowledge.ts';
import { executeBlockCommand, type BlockAction } from './blockCommands';
import { insertStandaloneTable, exitTable, removeTable, selectTableRange, clearTableCells } from './tableEditing';
import { tableDimensions } from './tableDimensions';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import type { Editor } from '@tiptap/core';
import type { EditorRequest } from './types';
import type {} from '@tiptap/extension-table';
import type {} from '@tiptap/extension-code-block';
import type {} from '@tiptap/extension-horizontal-rule';
import type {} from '@tiptap/starter-kit';
import type {} from '@tiptap/extension-list';

export function formatState(editor: Editor): FormatState {
  const { from, to } = editor.state.selection;
  const heading = editor.getAttributes('heading');
  const style = editor.getAttributes('textStyle');
  return {
    from, to, level: heading.level ?? 0,
    alignment: heading.textAlign ?? editor.getAttributes('paragraph').textAlign ?? 'left',
    fontSize: String(style.fontSize ?? '').replace(/px$/, ''),
    color: colorForPicker(style.color ?? ''),
    highlight: colorForPicker(editor.getAttributes('highlight').color ?? ''),
  };
}

export function executeEditorCommand(editor: Editor, request: EditorRequest, assets: Map<string, string>) {
  const { action, value, assetId, from, to } = request;
  if (editor.view.composing) throw new Error('请先确认当前输入的候选词');
  if (!editor.isEditable) throw new Error('当前正文不可编辑');
  if (action.startsWith('block') && action !== 'blockquote') {
    if (!request.blockId) throw new Error('请先选择内容块');
    executeBlockCommand(editor, action as BlockAction, request.blockId, value);
    return;
  }
  const range = from !== undefined && to !== undefined ? { from, to } : undefined;
  if (action === 'paragraphStyle') {
    if (!value || !/^[0-6]$/.test(value)) throw new Error('请选择正文或一至六级标题');
    applyParagraphStyle(editor, Number(value) as 0 | 1 | 2 | 3 | 4 | 5 | 6, range);
    return;
  }
  if (action === 'textAlign' || action === 'fontSize' || action === 'color' || action === 'highlight') {
    if (value === undefined || (action === 'textAlign' && !['left', 'center', 'right'].includes(value)))
      throw new Error('请选择有效的文字格式');
    applyTextFormat(editor, action, value, range);
    return;
  }
  let applied = false;
  const panelAction = ['selectRows', 'selectColumns', 'mergeCells', 'splitCell', 'clearCells', 'addRowBefore', 'addRow', 'deleteRow', 'addColumnBefore', 'addColumn', 'deleteColumn', 'header'].includes(action);
  let chain = panelAction ? editor.chain() : editor.chain().focus();
  if (from !== undefined && to !== undefined && !(editor.state.selection instanceof CellSelection && ['selectRows','selectColumns','mergeCells','splitCell','clearCells','addRow','addRowBefore','addColumn','addColumnBefore','deleteRow','deleteColumn','header','deleteTable','afterTable'].includes(action)) && !['replaceImage', 'deleteImage'].includes(action)) chain = chain.setTextSelection({ from, to });
  switch (action) {
    case 'table': {
      const dimensions = value ? JSON.parse(value) : {};
      const size = tableDimensions(dimensions.rows, dimensions.cols);
      applied = chain.command(({ tr }) => insertStandaloneTable(tr, size)).run(); break;
    }
    case 'selectRows': case 'selectColumns': {
      const { start, end } = JSON.parse(value || '{}');
      applied = chain.command(({ tr }) => selectTableRange(tr, action === 'selectRows' ? 'row' : 'column', start, end)).run(); break;
    }
    case 'mergeCells': applied = chain.mergeCells().run(); break;
    case 'splitCell': applied = chain.splitCell().run(); break;
    case 'clearCells': applied = chain.command(({ tr }) => clearTableCells(tr)).run(); break;
    case 'addRowBefore': applied = chain.addRowBefore().run(); break;
    case 'addColumnBefore': applied = chain.addColumnBefore().run(); break;
    case 'addRow': applied = chain.addRowAfter().run(); break;
    case 'deleteRow': case 'deleteColumn':
      applied = chain.command(({ state, chain: selectedChain }) => {
        const $from = state.selection.$from;
        let table; let tableStart = 0;
        for (let depth = $from.depth; depth > 0; depth--) {
          if ($from.node(depth).type.name === 'table') { table = $from.node(depth); tableStart = $from.start(depth); break; }
        }
        if (!table) return false;
        const map = TableMap.get(table);
        const selected = state.selection;
        const rect = selected instanceof CellSelection ? map.rectBetween(selected.$anchorCell.pos - tableStart, selected.$headCell.pos - tableStart) : null;
        const last = action === 'deleteRow' ? table.childCount === 1 || !!rect && rect.bottom - rect.top === map.height : map.width === 1 || !!rect && rect.right - rect.left === map.width;
        return last ? selectedChain().deleteTable().run()
          : action === 'deleteRow' ? selectedChain().deleteRow().run() : selectedChain().deleteColumn().run();
      }).run();
      break;
    case 'addColumn': applied = chain.addColumnAfter().run(); break;
    case 'header': applied = chain.toggleHeaderRow().run(); break;
    case 'deleteTable': applied = chain.command(({ tr }) => removeTable(tr)).run(); break;
    case 'afterTable': applied = chain.command(({ tr }) => exitTable(tr)).run(); break;
    case 'codeBlock':
      applied = !value?.trim() && editor.isActive('codeBlock')
        ? chain.setParagraph().run()
        : chain.toggleCodeBlock({ language: value?.trim() || 'text' }).run();
      break;
    case 'divider': applied = chain.setHorizontalRule().run(); break;
    case 'image': case 'replaceImage':
      if (!assetId || !value?.startsWith('data:image/')) throw new Error('图片资源无效');
      assets.set(assetId, value);
      if (action === 'replaceImage') {
        if (from === undefined || editor.state.doc.nodeAt(from)?.type.name !== 'image') throw new Error('图片位置已变化，请重新选择');
        const previous = editor.state.doc.nodeAt(from)!;
        applied = chain.setNodeSelection(from).insertContent({ type: 'image', attrs: { ...previous.attrs, assetId, src: `asset://${assetId}` } }).run();
      } else applied = chain.insertContent([{ type: 'image', attrs: { assetId, src: `asset://${assetId}` } }, { type: 'paragraph' }]).run();
      break;
    case 'deleteImage':
      if (from === undefined || editor.state.doc.nodeAt(from)?.type.name !== 'image') throw new Error('图片位置已变化，请重新选择');
      applied = chain.setNodeSelection(from).deleteSelection().run(); break;
    case 'link':
      if (value && parseInternalLink(value)) { const address = parseInternalLink(value)!; applied = chain.insertContent({ type: 'documentLink', attrs: { documentId: address.documentId, blockId: address.blockId || null } }).run(); break; }
      if (!value?.trim()) applied = chain.extendMarkRange('link').unsetLink().run();
      else if (/^(https?:\/\/|mailto:)/i.test(value.trim())) {
        const href = value.trim();
        applied = chain.command(({ tr, chain: selectedChain }) => {
          const link = tr.doc.resolve(tr.selection.from).marks().some(mark => mark.type.name === 'link');
          return tr.selection.empty && !link
            ? selectedChain().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run()
            : selectedChain().extendMarkRange('link').setLink({ href }).run();
        }).run();
      }
      else throw new Error('请输入 http、https 或 mailto 链接');
      break;
    case 'heading': applied = chain.toggleHeading({ level: Number(value) === 2 ? 2 : 1 }).run(); break;
    case 'bold': applied = chain.toggleBold().run(); break;
    case 'italic': applied = chain.toggleItalic().run(); break;
    case 'strike': applied = chain.toggleStrike().run(); break;
    case 'bulletList': applied = chain.toggleBulletList().run(); break;
    case 'orderedList': applied = chain.toggleOrderedList().run(); break;
    case 'taskList': applied = chain.toggleTaskList().run(); break;
    case 'blockquote': applied = chain.toggleBlockquote().run(); break;
    case 'undo': applied = chain.undo().run(); break;
    case 'redo': applied = chain.redo().run(); break;
    default: throw new Error('不支持的编辑操作');
  }
  if (!applied) throw new Error('当前位置无法执行此操作，请先选择对应的内容');
}
