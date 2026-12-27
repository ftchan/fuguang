import { NodeSelection } from '@tiptap/pm/state';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { ensureTableParagraphs, tableParagraphPlugin } from '../src/editor/tableEditing';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin } from '@tiptap/pm/state';
import { handleListEnter, insertSoftBreak, editorBeforeInput } from '@yumo/editor-core/listEnter.ts';
import { taskEditorKey, mobileKeyDown, consumeInferredTaskEnter } from '../src/editor/taskKeys';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import { TextAlignment } from '@yumo/editor-core/textAlignment.ts';
import { executeEditorCommand, formatState } from '../src/editor/commands';
import type { EditorCommand } from '../src/editor/bridge';
const dom = new JSDOM('<!doctype html><html><body></body></html>');
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'getComputedStyle']) Object.defineProperty(globalThis, key, { configurable: true, value: (dom.window as any)[key] });
// Focus scheduling concerns WebView layout, not the document transactions under test.
Object.assign(globalThis, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
function fixture() {
  const editor = new Editor({ editorProps: { handleScrollToSelection: () => true }, extensions: [Extension.create({ name: 'testTaskInput', priority: 1100, addKeyboardShortcuts() { return { Enter: () => consumeInferredTaskEnter(this.editor.view) || handleListEnter(this.editor), 'Shift-Enter': () => insertSoftBreak(this.editor), Backspace: () => taskEditorKey(this.editor.view, 'Backspace') }; }, addProseMirrorPlugins() { return [tableParagraphPlugin(() => this.editor.isEditable), new Plugin({ props: { handleDOMEvents: { beforeinput: (view,event) => editorBeforeInput(this.editor,view,event), keydown: (view,event) => mobileKeyDown(this.editor,view,event) } } })]; } }), StarterKit.configure({ trailingNode: false }), TextStyle, FontSize, Color, Highlight.configure({ multicolor: true }), TextAlignment, TaskList, TaskItem, TableKit.configure({ table: { allowTableNodeSelection: true } }), Image.extend({ addAttributes() { return { ...this.parent?.(), assetId: { default: null } }; } })], content: '<p>测试正文</p>' });
  document.body.append(editor.view.dom);
  const assets = new Map<string, string>();
  const run = (action: EditorCommand, options: Record<string, any> = {}) => executeEditorCommand(editor, { documentId: 'test', sessionId: 'test', revision: 1, action, ...options }, assets);
  return { editor, run };
}
for (const action of ['bold', 'italic', 'strike'] as const) test(`${action}: apply and remove selected text formatting`, () => {
  const { editor, run } = fixture();
  try { run(action, { from: 1, to: 5 }); assert.equal(editor.isActive(action), true); run(action); assert.equal(editor.isActive(action), false); assert.equal(editor.state.doc.textContent, '测试正文'); } finally { editor.destroy(); }
});
for (const [action, value, node] of [['heading','1','heading'],['heading','2','heading'],['bulletList',undefined,'bulletList'],['orderedList',undefined,'orderedList'],['taskList',undefined,'taskList'],['blockquote',undefined,'blockquote'],['codeBlock','typescript','codeBlock']] as const) test(`${action} ${value ?? ''}: insert/toggle out preserves content`, () => {
  const { editor, run } = fixture();
  try { run(action, { value }); assert.equal(editor.isActive(node), true); run(action, { value }); assert.equal(editor.isActive(node), false); assert.equal(editor.state.doc.textContent, '测试正文'); } finally { editor.destroy(); }
});
test('table: add/delete rows and columns, header and whole table', () => {
  const { editor, run } = fixture();
  try {
    run('table');
    const table = () => { let found: any; editor.state.doc.descendants(n => { if(n.type.name === 'table') found = n; }); return found; };
    assert.equal(table().childCount, 3); assert.equal(table().firstChild.childCount, 3);
    run('addRow'); assert.equal(table().childCount, 4); run('deleteRow'); assert.equal(table().childCount, 3);
    run('addColumn'); assert.equal(table().firstChild.childCount, 4); run('deleteColumn'); assert.equal(table().firstChild.childCount, 3);
    let tablePos=0; editor.state.doc.descendants((n,p) => { if(n.type.name==='table') tablePos=p; }); editor.commands.setTextSelection(tablePos+4);
    const beforeHeader = table().firstChild.firstChild.type.name;
    run('header'); assert.notEqual(table().firstChild.firstChild.type.name, beforeHeader);
    run('header'); assert.equal(table().firstChild.firstChild.type.name, beforeHeader);
    run('deleteTable'); assert.equal(table(), undefined);
    assert.throws(() => run('deleteRow'), /当前位置/);
  } finally { editor.destroy(); }
});
test('link: insert/update and remove entire link at collapsed caret', () => {
  const { editor, run } = fixture();
  try {
    run('link', { value:'https://example.com', from:1, to:5 });
    run('link', { value:' https://example.org ', from:3, to:3 });
    assert.equal(editor.getAttributes('link').href, 'https://example.org');
    run('link', { value:'', from:3, to:3 });
    assert.equal(JSON.stringify(editor.getJSON()).includes('"link"'), false);
    assert.throws(() => run('link', { value:'javascript:alert(1)' }), /请输入/);
  } finally { editor.destroy(); }
});
test('image: insert/replace/delete updates document and rejects stale position', () => {
  const { editor, run } = fixture();
  try {
    let updates = 0; editor.on('update', () => updates++);
    run('image', { assetId:'one', value:'data:image/png;base64,AA==' });
    let pos = -1; editor.state.doc.descendants((n,p) => { if(n.type.name === 'image') pos=p; });
    run('replaceImage', { from:pos, assetId:'two', value:'data:image/png;base64,AA==' });
    assert.equal(editor.state.doc.nodeAt(pos)?.attrs.assetId, 'two');
    run('deleteImage', { from:pos });
    assert.equal(JSON.stringify(editor.getJSON()).includes('asset://'), false);
    assert.equal(updates, 3);
    assert.throws(() => run('deleteImage', { from:pos }), /图片位置/);
  } finally { editor.destroy(); }
});
test('divider: insert, select/delete, undo and redo emit document updates', () => {
  const { editor, run } = fixture();
  try {
    run('divider'); let pos=-1; editor.state.doc.descendants((n,p) => { if(n.type.name==='horizontalRule') pos=p; }); assert.ok(pos>=0);
    editor.commands.setNodeSelection(pos); editor.commands.deleteSelection();
    assert.equal(JSON.stringify(editor.getJSON()).includes('horizontalRule'), false);
    run('undo'); run('redo'); assert.equal(JSON.stringify(editor.getJSON()).includes('horizontalRule'), false);
  } finally { editor.destroy(); }
});
test('readonly and IME composition reject mutations', () => {
  const { editor, run } = fixture();
  try { const original=editor.getJSON(); editor.setEditable(false); assert.throws(() => run('bold'), /不可编辑/); editor.setEditable(true); (editor.view as any).input.composing=true; assert.throws(() => run('table'), /候选词/); assert.deepEqual(editor.getJSON(),original); } finally { editor.destroy(); }
});
test('link at empty caret inserts visible URL, undo/redo restores it', () => {
  const { editor, run }=fixture();
  try { run('link',{value:'https://example.com'}); assert.ok(editor.getText().includes('https://example.com')); run('undo'); assert.equal(editor.state.doc.textContent,'测试正文'); run('redo'); assert.ok(editor.getText().includes('https://example.com')); } finally { editor.destroy(); }
});
for(const action of ['deleteRow','deleteColumn'] as const) test(`table: ${action} on last remaining dimension removes table`,()=>{
  const {editor,run}=fixture();
  try { run('table'); for(let i=0;i<3;i++) { let pos=0; editor.state.doc.descendants((n,p)=>{if(n.type.name==='table') pos=p;}); editor.commands.setTextSelection(pos+4); run(action); } assert.equal(JSON.stringify(editor.getJSON()).includes('table'),false); } finally {editor.destroy();}
});
test('task checkbox click updates JSON; remove list and restore serialized content',()=>{
  const {editor,run}=fixture();
  try { run('taskList'); const checkbox=editor.view.dom.querySelector('input')!; checkbox.click(); let checked=false; editor.state.doc.descendants(n=>{if(n.type.name==='taskItem') checked=n.attrs.checked;}); assert.equal(checked,true); const saved=editor.getJSON(); run('taskList'); assert.equal(editor.isActive('taskList'),false); editor.commands.setContent(saved); assert.deepEqual(editor.getJSON(),saved); } finally {editor.destroy();}
});
for (const size of [{rows:1,cols:1},{rows:2,cols:5},{rows:7,cols:3}]) test(`custom table ${size.rows}x${size.cols} inserts exact dimensions and deletes`,()=>{
  const {editor,run}=fixture();
  try {run('table',{value:JSON.stringify(size)}); let table:any; editor.state.doc.descendants(n=>{if(n.type.name==='table') table=n;}); assert.equal(table.childCount,size.rows); assert.equal(table.firstChild.childCount,size.cols); run('deleteTable'); assert.equal(JSON.stringify(editor.getJSON()).includes('table'),false);} finally {editor.destroy();}
});
for(const size of [{rows:0,cols:3},{rows:2.5,cols:2},{rows:51,cols:2},{rows:2,cols:21},{rows:'',cols:2}]) test(`invalid table dimensions ${JSON.stringify(size)} do not change content`,()=>{
  const {editor,run}=fixture();
  try {const before=editor.getJSON(); assert.throws(()=>run('table',{value:JSON.stringify(size)}),/整数/);assert.deepEqual(editor.getJSON(),before);} finally {editor.destroy();}
});
for(const inputType of ['deleteContentBackward','deleteWordBackward','deleteSoftLineBackward']) test(`mobile ${inputType} removes trailing empty checkbox and moves caret back`,()=>{
  const {editor}=fixture();
  try {
    editor.commands.setContent({type:'doc',content:[{type:'taskList',content:[{type:'taskItem',attrs:{checked:true},content:[{type:'paragraph',content:[{type:'text',text:'前一项'}]}]},{type:'taskItem',attrs:{checked:false},content:[{type:'paragraph'}]}]}]});
    let empty=0; editor.state.doc.descendants((n,p)=>{if(n.type.name==='taskItem'&&!n.textContent) empty=p+2;});
    editor.commands.setTextSelection(empty);
    const event=new dom.window.InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true});
    editor.view.dom.dispatchEvent(event);
    assert.equal(event.defaultPrevented,true);assert.equal(editor.view.dom.querySelectorAll('input[type=checkbox]').length,1);
    assert.equal(editor.state.selection.$from.parent.textContent,'前一项');assert.equal(editor.state.selection.$from.parentOffset,3);
    assert.ok(editor.state.selection.from<empty);
  } finally {editor.destroy();}
});
test('mobile deletion of sole checkbox removes DOM checkbox and indentation',()=>{
  const {editor}=fixture();
  try {editor.commands.setContent('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p></p></li></ul>');editor.commands.setTextSelection(3);editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true}));assert.equal(editor.view.dom.querySelectorAll('input').length,0);assert.equal(editor.state.doc.firstChild?.type.name,'paragraph');assert.equal(editor.state.selection.from,1);} finally {editor.destroy();}
});
test('nested checkbox Backspace removes selected checkbox rather than just outdenting it',()=>{
  const {editor}=fixture();
  try {editor.commands.setContent('<ul data-type="taskList"><li data-type="taskItem"><p>父项</p><ul data-type="taskList"><li data-type="taskItem"><p>子项</p></li></ul></li></ul>');let pos=0;editor.state.doc.descendants((n,p)=>{if(n.type.name==='paragraph'&&n.textContent==='子项')pos=p+1;});editor.commands.setTextSelection(pos);editor.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Backspace',keyCode:8,bubbles:true,cancelable:true}));assert.equal(editor.state.selection.$from.parent.textContent,'子项');assert.notEqual(editor.state.selection.$from.node(-1).type.name,'taskItem');assert.equal(editor.view.dom.querySelectorAll('input').length,1);} finally {editor.destroy();}
});
test('noncancelable mobile deletion repairs a no-op without double-deleting native edits',async()=>{
  const {editor}=fixture();
  try {
    const reset=()=>{editor.commands.setContent('<ul data-type="taskList"><li data-type="taskItem"><p></p></li></ul>');editor.commands.setTextSelection(3);};
    reset();editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:false}));
    await new Promise(resolve=>setTimeout(resolve,65));assert.equal(editor.view.dom.querySelectorAll('input').length,0);
    reset();editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:false}));
    editor.commands.setContent('<p>输入法已处理</p>');const expected=editor.getJSON();await new Promise(resolve=>setTimeout(resolve,65));assert.deepEqual(editor.getJSON(),expected);
  } finally {editor.destroy();}
});
function twoEmptyTasks(editor: Editor) {
  editor.commands.setContent('<ul data-type="taskList"><li data-type="taskItem"><p></p></li><li data-type="taskItem"><p></p></li></ul>');
  let last=0;editor.state.doc.descendants((node,pos)=>{if(node.type.name==='taskItem')last=pos+2;});editor.commands.setTextSelection(last);
}
function inferredKey(editor: Editor, key: string) {
  // Same entry point used by ProseMirror DOM reconciliation, deliberately
  // bypassing DOM keydown (which denotes a genuine user key).
  return editor.view.someProp('handleKeyDown', handler=>handler(editor.view,new dom.window.KeyboardEvent('keydown',{key,keyCode:key==='Enter'?13:8})));
}
for(const cancelable of [true,false]) test(`delete then inferred Enter never creates a checkbox (cancelable=${cancelable})`,async()=>{
  const {editor}=fixture();
  try {
    twoEmptyTasks(editor);
    editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable}));
    assert.equal(inferredKey(editor,'Enter'),true);
    await new Promise(resolve=>setTimeout(resolve,65));
    assert.equal(editor.view.dom.querySelectorAll('input').length,1);
    const deleted=editor.getJSON(),cursor=editor.state.selection.from;
    inferredKey(editor,'Enter');inferredKey(editor,'Backspace');
    assert.deepEqual(editor.getJSON(),deleted);assert.equal(editor.state.selection.from,cursor);
  } finally {editor.destroy();}
});
for(const kind of ['keydown','beforeinput'] as const) test(`real ${kind} Enter immediately after deletion exits the remaining empty task`,()=>{
  const {editor}=fixture();
  try {
    twoEmptyTasks(editor);editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true}));
    assert.equal(editor.view.dom.querySelectorAll('input').length,1);
    editor.view.dom.dispatchEvent(kind==='keydown'?new dom.window.KeyboardEvent('keydown',{key:'Enter',keyCode:13,bubbles:true,cancelable:true}):new dom.window.InputEvent('beforeinput',{inputType:'insertParagraph',bubbles:true,cancelable:true}));
    assert.equal(editor.view.dom.querySelectorAll('input').length,0);
    assert.equal(editor.state.doc.firstChild?.type.name,'paragraph');
  } finally {editor.destroy();}
});
test('consecutive real Backspace inputs remove both checkboxes without being deduplicated',()=>{
  const {editor}=fixture();
  try {twoEmptyTasks(editor);for(let i=0;i<2;i++) editor.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Backspace',keyCode:8,bubbles:true,cancelable:true}));assert.equal(editor.view.dom.querySelectorAll('input').length,0);assert.equal(editor.state.doc.firstChild?.type.name,'paragraph');}finally{editor.destroy();}
});
function tables(editor: Editor) {
  const found: {pos:number; node:any; parent:string}[]=[];
  editor.state.doc.descendants((node,pos,parent)=>{if(node.type.name==='table')found.push({pos,node,parent:parent!.type.name});});
  return found;
}
test('table insertion supplies a trailing paragraph without StarterKit trailingNode',()=>{
  const {editor,run}=fixture();
  try {editor.commands.setContent('<p></p>');run('table');const t=tables(editor)[0];assert.equal(editor.state.doc.nodeAt(t.pos+t.node.nodeSize)?.type.name,'paragraph');run('afterTable');assert.equal(editor.state.selection.$from.depth,1);editor.commands.insertContent('表格后正文');assert.equal(editor.state.doc.lastChild?.textContent,'表格后正文');assert.equal(tables(editor)[0].node.textContent,'');}finally{editor.destroy();}
});
for(const action of ['image','taskList','divider'] as const) test(`exit table then insert ${action} outside every cell`,()=>{
  const {editor,run}=fixture();
  try {run('table');run('afterTable');run(action,action==='image'?{assetId:'after',value:'data:image/png;base64,AA=='}:{});const type={image:'image',taskList:'taskList',divider:'horizontalRule'}[action];const top:string[]=[];editor.state.doc.forEach(n=>top.push(n.type.name));assert.ok(top.includes(type));assert.equal(JSON.stringify(tables(editor)[0].node.toJSON()).includes(`"${type}"`),false);}finally{editor.destroy();}
});
test('insert from a selected cell creates a sibling table and preserves selected cell text, undo/redo',()=>{
  const {editor,run}=fixture();
  try {
    run('table');editor.commands.insertContent('原单元格');const first=tables(editor)[0];const from=first.pos+4;
    const original=first.node.toJSON();editor.view.dispatch(closeHistory(editor.state.tr));
    run('table',{from,to:from+4,value:JSON.stringify({rows:2,cols:4})});
    assert.equal(tables(editor).length,2);assert.ok(tables(editor).every(t=>t.parent==='doc'));assert.deepEqual(tables(editor)[0].node.toJSON(),original);assert.equal(tables(editor)[1].node.childCount,2);assert.equal(tables(editor)[1].node.firstChild.childCount,4);
    const between=editor.state.doc.nodeAt(first.pos+first.node.nodeSize);assert.equal(between?.type.name,'paragraph');
    run('undo');assert.equal(tables(editor).length,1);assert.deepEqual(tables(editor)[0].node.toJSON(),original);run('redo');assert.equal(tables(editor).length,2);
  }finally{editor.destroy();}
});
for(const location of ['inside','after','node'] as const) test(`delete entire table from ${location} keeps surrounding content and a valid caret`,()=>{
  const {editor,run}=fixture();
  try {editor.commands.setContent('<p>之前</p><p></p><p>之后</p>');editor.commands.setTextSelection(5);run('table');const t=tables(editor)[0];if(location==='after')run('afterTable');if(location==='node')editor.commands.setNodeSelection(t.pos);run('deleteTable');assert.equal(tables(editor).length,0);assert.equal(editor.state.doc.textContent,'之前之后');assert.equal(editor.state.selection.$from.parent.isTextblock,true);}finally{editor.destroy();}
});
test('legacy table-only document gets an editable exit once and remains deletable',()=>{
  const {editor,run}=fixture();
  try {run('table');const old=tables(editor)[0].node.toJSON();editor.setEditable(false);editor.commands.setContent({type:'doc',content:[old]});assert.equal(editor.state.doc.childCount,1);editor.setEditable(true);editor.commands.command(({tr})=>{ensureTableParagraphs(tr);return true;});assert.equal(editor.state.doc.childCount,2);const fixed=editor.getJSON();editor.commands.command(({tr})=>{ensureTableParagraphs(tr);return true;});assert.deepEqual(editor.getJSON(),fixed);editor.commands.setTextSelection(4);run('afterTable');run('deleteTable');assert.equal(tables(editor).length,0);assert.equal(editor.state.doc.firstChild?.type.name,'paragraph');}finally{editor.destroy();}
});
test('insert inside an old nested table is placed outside the outermost table',()=>{
  const {editor,run}=fixture();
  try {run('table');const table=tables(editor)[0].node.toJSON();const nested=JSON.parse(JSON.stringify(table));nested.content[0].content[0].content.push(table);editor.commands.setContent({type:'doc',content:[nested]});const inner=tables(editor)[1];editor.commands.setTextSelection(inner.pos+4);run('table');const result=tables(editor);assert.equal(result.length,3);assert.equal(result[2].parent,'doc');assert.equal(editor.state.doc.childCount,4);}finally{editor.destroy();}
});
test('inserting from a paragraph before an existing table respects that location',()=>{
  const {editor,run}=fixture();
  try{run('table',{value:JSON.stringify({rows:1,cols:2})});const old=tables(editor)[0].node.toJSON();editor.commands.setContent({type:'doc',content:[{type:'paragraph'},old]});editor.commands.setTextSelection(1);run('table',{value:JSON.stringify({rows:2,cols:1})});assert.equal(tables(editor)[0].node.childCount,2);assert.deepEqual(tables(editor)[1].node.toJSON(),old);}finally{editor.destroy();}
});
for(const source of ['keydown','beforeinput'] as const) test(`table Backspace from following content has two stages (${source})`,()=>{
  const {editor,run}=fixture();
  try {
    editor.commands.setContent('<p></p>');run('table');run('afterTable');editor.commands.insertContent('后续正文');
    const t=tables(editor)[0];editor.commands.setTextSelection(t.pos+t.node.nodeSize+1);
    const backspace=()=>editor.view.dom.dispatchEvent(source==='keydown'?new dom.window.KeyboardEvent('keydown',{key:'Backspace',keyCode:8,bubbles:true,cancelable:true}):new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable:true}));
    backspace();assert.equal(tables(editor).length,1);assert.ok(editor.state.selection instanceof NodeSelection);assert.equal(editor.state.selection.node.type.name,'table');assert.ok(editor.view.dom.querySelector('.table-delete-boundary'));
    const boundary=editor.getJSON();inferredKey(editor,'Enter');inferredKey(editor,'Backspace');assert.deepEqual(editor.getJSON(),boundary);
    backspace();assert.equal(tables(editor).length,0);assert.equal(editor.state.doc.textContent,'后续正文');assert.equal(editor.state.selection.$from.parentOffset,0);
  }finally{editor.destroy();}
});
test('Backspace at task after a table removes its checkbox before crossing the intervening paragraph',()=>{
  const {editor,run}=fixture();
  try {run('table');run('afterTable');run('taskList');const t=tables(editor)[0];let pos=0;editor.state.doc.descendants((n,p)=>{if(n.type.name==='taskItem')pos=p+2;});editor.commands.setTextSelection(pos);editor.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Backspace',keyCode:8,bubbles:true,cancelable:true}));assert.equal(tables(editor).length,1);assert.equal(editor.view.dom.querySelectorAll('input').length,0);assert.equal(editor.state.selection.$from.parent.type.name,'paragraph');assert.ok(editor.state.doc.textContent.includes('测试正文'));}finally{editor.destroy();}
});
test('empty gap between adjacent tables is compact, becomes normal paragraph when typed into',()=>{
  const {editor,run}=fixture();
  try {editor.commands.setContent('<p></p>');run('table');run('table');assert.equal(editor.view.dom.querySelectorAll('p.table-gap').length,1);const t=tables(editor)[0];editor.commands.setTextSelection(t.pos+t.node.nodeSize+1);editor.commands.insertContent('两表之间');assert.equal(editor.view.dom.querySelectorAll('p.table-gap').length,0);assert.ok(editor.getText().includes('两表之间'));}finally{editor.destroy();}
});
for(const axis of ['row','column'] as const) test(`multi-${axis} selection survives bridge ranges and merges/splits without losing contents`,()=>{
  const {editor,run}=fixture();
  try {
    editor.commands.setContent('<p></p>');run('table');
    let cells:{pos:number;text:string}[]=[];editor.state.doc.descendants((n,p)=>{if(n.type.name==='tableCell'||n.type.name==='tableHeader')cells.push({pos:p,text:`格${cells.length+1}`});});
    for(const {pos,text} of cells.reverse()) editor.commands.insertContentAt(pos+2,text);
    const before=editor.state.doc.textContent;
    run(axis==='row'?'selectRows':'selectColumns',{value:JSON.stringify({start:0,end:1})});assert.ok(editor.state.selection instanceof CellSelection);
    const selected=editor.state.selection;const expectedCells=6;let count=0;selected.forEachCell(()=>count++);assert.equal(count,expectedCells);
    run('mergeCells',{from:selected.from,to:selected.to});assert.equal(editor.state.doc.textContent.length,before.length);const map=TableMap.get(tables(editor)[0].node);assert.equal(map.width,3);assert.equal(map.height,3);
    let merged:any;editor.state.doc.descendants(n=>{if(n.attrs.rowspan>1||n.attrs.colspan>1)merged=n;});assert.ok(merged);assert.equal(merged.attrs.rowspan,axis==='row'?2:3);assert.equal(merged.attrs.colspan,axis==='row'?3:2);
    run('splitCell');assert.equal(new Set(TableMap.get(tables(editor)[0].node).map).size,9);for(let i=1;i<=9;i++)assert.ok(editor.getText().includes(`格${i}`));
  }finally{editor.destroy();}
});
for(const axis of ['row','column'] as const) test(`selected multiple ${axis}s delete together and deleting all removes table`,()=>{
  const {editor,run}=fixture();
  try {run('table');run(axis==='row'?'selectRows':'selectColumns',{value:JSON.stringify({start:0,end:1})});run(axis==='row'?'deleteRow':'deleteColumn');const map=TableMap.get(tables(editor)[0].node);assert.equal(axis==='row'?map.height:map.width,1);run(axis==='row'?'selectRows':'selectColumns',{value:JSON.stringify({start:0,end:0})});run(axis==='row'?'deleteRow':'deleteColumn');assert.equal(tables(editor).length,0);}finally{editor.destroy();}
});
test('row/column insert before and after, clear selected contents without deleting cells',()=>{
  const {editor,run}=fixture();
  try {run('table');editor.commands.insertContent('清空内容');run('selectRows',{value:JSON.stringify({start:0,end:0})});run('clearCells');assert.equal(tables(editor)[0].node.textContent,'');run('addRowBefore');run('addRow');run('addColumnBefore');run('addColumn');const map=TableMap.get(tables(editor)[0].node);assert.equal(map.height,5);assert.equal(map.width,5);}finally{editor.destroy();}
});

test('code block with a language can exit via an empty language panel', () => {
  const { editor, run } = fixture();
  try {
    run('codeBlock', { value: 'typescript' });
    const before = editor.state.doc.textContent;
    editor.view.dispatch(closeHistory(editor.state.tr));
    run('codeBlock', { value: '' });
    assert.equal(editor.isActive('codeBlock'), false);
    assert.equal(editor.state.doc.firstChild?.type.name, 'paragraph');
    assert.equal(editor.state.doc.textContent, before);
    run('undo');
    assert.equal(editor.isActive('codeBlock'), true);
  } finally { editor.destroy(); }
});

for (const action of ['bulletList','orderedList','taskList'] as const) {
  for (const shiftKey of [false,true]) test(action + (shiftKey?' Shift-Enter':' Enter') + ' continues content then exits the empty sibling',()=>{
    const { editor, run } = fixture();
    try {
      run(action);
      editor.commands.setTextSelection('测试正文'.length + 3);
      const enter = () => editor.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',keyCode:13,shiftKey,bubbles:true,cancelable:true}));
      enter();
      const list = editor.state.doc.firstChild!;
      assert.equal(list.type.name, action);
      assert.equal(list.childCount, 2);
      if(action==='taskList')assert.equal(list.lastChild!.attrs.checked,false);
      enter();
      assert.equal(editor.state.doc.firstChild!.childCount, 1);
      assert.equal(editor.state.doc.lastChild!.type.name, 'paragraph');
      assert.equal(editor.state.doc.textContent,'测试正文');
      assert.equal(editor.state.selection.$from.depth,1);
      editor.commands.undo();
      assert.equal(editor.state.doc.firstChild!.childCount,2);
    } finally { editor.destroy(); }
  });
}

test('WebView keydown alone handles list Enter and ignores composition',()=>{
  const {editor,run}=fixture();
  try {
    run('bulletList');
    editor.commands.setTextSelection(7);
    const key=(isComposing:boolean)=>new dom.window.KeyboardEvent('keydown',{key:'Enter',keyCode:13,isComposing,cancelable:true});
    const original=editor.getJSON();
    assert.equal(mobileKeyDown(editor,editor.view,key(true)),false);
    assert.deepEqual(editor.getJSON(),original);
    const event=key(false);
    assert.equal(mobileKeyDown(editor,editor.view,event),true);
    assert.equal(event.defaultPrevented,true);
    assert.equal(editor.state.doc.firstChild!.childCount,2);
    assert.equal(mobileKeyDown(editor,editor.view,key(false)),true);
    assert.equal(editor.state.doc.lastChild!.type.name,'paragraph');
  } finally {editor.destroy();}
});

test('格式面板恢复选区，支持段落与文字格式、独立撤销和只读保护', () => {
  const { editor, run } = fixture();
  try {
    const range = { from: 1, to: 3 };
    const apply = (action: EditorCommand, value: string) => run(action, { ...range, value });
    for (let level = 6; level >= 0; level--) {
      apply('paragraphStyle', String(level));
      assert.equal(formatState(editor).level, level);
    }
    for (const alignment of ['right', 'left', 'center']) {
      apply('textAlign', alignment);
      assert.equal(formatState(editor).alignment, alignment);
    }
    editor.commands.setTextSelection(5);
    apply('fontSize', '24');
    apply('color', '#aa0000');
    apply('highlight', '#ffee00');
    assert.deepEqual(formatState(editor), { ...range, alignment: 'center', level: 0, fontSize: '24', color: '#aa0000', highlight: '#ffee00' });
    assert.equal(editor.getJSON().content![0].content![1].marks, undefined);
    editor.commands.undo();
    assert.equal(formatState(editor).highlight, '');
    assert.equal(formatState(editor).color, '#aa0000');
    editor.commands.redo();
    assert.equal(formatState(editor).highlight, '#ffee00');
    for (const action of ['color', 'highlight', 'fontSize'] as const) apply(action, '');
    assert.equal(editor.getJSON().content![0].content![0].marks, undefined);
    assert.throws(() => apply('paragraphStyle', '7'));
    assert.throws(() => apply('textAlign', 'invalid'));
    editor.setEditable(false);
    assert.throws(() => apply('color', '#ff0000'), /不可编辑/);
  } finally { editor.destroy(); }
});
