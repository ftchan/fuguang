import {Slice} from '@tiptap/pm/model'
import {closeHistory} from '@tiptap/pm/history'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {Editor} from '@tiptap/core'
import {extensions} from '../src/components/editorExtensions'
import {executeEditorCommand, executeToolbarCommand, handleToolbarScroll} from '../src/components/editorCommands'
import {tableInfo} from '../../packages/editor-core/src/tableEditing'
import {editorWordCount} from '../src/components/editorWordCount'
import {extractText, type ContentNode} from '@yumo/core/domain/document.ts'
import {applyTextFormat,colorForPicker,backgroundInk} from '../src/components/textFormat'
const dom = new JSDOM('<!doctype html><body></body>', {pretendToBeVisual:true})
for (const key of ['window','document','navigator','HTMLElement','Element','Node','MutationObserver','getComputedStyle','CustomEvent']) Object.defineProperty(globalThis,key,{configurable:true,value:(dom.window as any)[key]})
Object.assign(globalThis,{requestAnimationFrame:(f:any)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window,{matchMedia:()=>({matches:false})})
function fixture(content='<p>alpha beta</p>') {return new Editor({element:document.createElement('div'),extensions:extensions.filter(e=>!['blockControls','knowledgeTools'].includes(e.name)),content,editorProps:{handleScrollToSelection:()=>true}})}
function key(editor:Editor,key:string,extra={}) {return editor.view.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}))}
function command(editor:Editor,action:string,value?:string){executeEditorCommand(editor,{action,value} as any,new Map())}
test('text colors, background and px size retain selection, serialize, and undo independently',async()=>{
 const e=fixture();await new Promise(resolve=>setTimeout(resolve,10));try{
  e.commands.setTextSelection({from:1,to:6});const before=e.getJSON()
  applyTextFormat(e,'color','#0485f7');const colored=e.getJSON()
  applyTextFormat(e,'highlight','#fef08a');const highlighted=e.getJSON()
  applyTextFormat(e,'fontSize','23.5');const sized=e.getJSON()
  assert.equal(e.getAttributes('textStyle').fontSize,'23.5px')
  assert.equal(e.state.selection.from,1);assert.equal(e.state.selection.to,6)
  const restored=fixture(sized as any);try{assert.deepEqual(restored.getJSON(),sized);assert.match(restored.getHTML(),/font-size: 23.5px/)}finally{restored.destroy()}
  e.commands.undo();assert.deepEqual(e.getJSON(),highlighted)
  e.commands.undo();assert.deepEqual(e.getJSON(),colored)
  e.commands.undo();assert.deepEqual(e.getJSON(),before)
  e.commands.redo();assert.deepEqual(e.getJSON(),colored)
 }finally{e.destroy()}
})
test('typing inherits formatting, clearing preserves other marks, invalid size does not mutate',()=>{
 const e=fixture();try{
  e.commands.setTextSelection(6);applyTextFormat(e,'fontSize','24');applyTextFormat(e,'color','#0485f7');e.commands.insertContent('新文字')
  assert.equal(e.getAttributes('textStyle').fontSize,'24px')
  e.commands.setTextSelection({from:6,to:9});applyTextFormat(e,'fontSize','')
  assert.equal(e.getAttributes('textStyle').fontSize,null);assert.equal(e.getAttributes('textStyle').color,'#0485f7')
  const before=e.getJSON();assert.throws(()=>applyTextFormat(e,'fontSize','0'));assert.throws(()=>applyTextFormat(e,'fontSize','1000'));assert.deepEqual(e.getJSON(),before)
 }finally{e.destroy()}
})
test('custom text and background colors preserve alpha through rendering and reopening',()=>{
 const e=fixture();try{
  e.commands.setTextSelection({from:1,to:6})
  applyTextFormat(e,'color','#386cb080');applyTextFormat(e,'highlight','#fea35040')
  const before=e.getJSON()
  assert.equal(e.getAttributes('textStyle').color,'#386cb080')
  assert.equal(e.getAttributes('highlight').color,'#fea35040')
  const html=e.getHTML()
  assert.match(html,/color: rgba\(56, 108, 176, 0.5\)/);assert.match(html,/background-color: rgba\(254, 163, 80, 0.25\)/)
  const reopened=fixture(html);try{
   reopened.commands.setTextSelection({from:1,to:6})
   assert.equal(colorForPicker(reopened.getAttributes('textStyle').color),'#386cb080')
   assert.equal(colorForPicker(reopened.getAttributes('highlight').color),'#fea35040')
  }finally{reopened.destroy()}
  assert.throws(()=>applyTextFormat(e,'color','#386cb08'));assert.deepEqual(e.getJSON(),before)
  e.commands.undo();assert.equal(e.getAttributes('textStyle').color,'#386cb080');assert.equal(e.getAttributes('highlight').color,undefined)
 }finally{e.destroy()}
})
test('soft break has no added whitespace in paragraph and code',()=>{
 for(const html of ['<p>alpha</p>','<pre><code>  alpha</code></pre>']) {
  const e=fixture(html);try{let pos=0;e.state.doc.descendants((n,p)=>{if(n.isText)pos=p+n.nodeSize});e.commands.setTextSelection(pos);key(e,'Enter',{shiftKey:true});e.commands.insertContent('beta');assert.match(e.getText(),/alpha\nbeta/);assert.doesNotMatch(e.getText(),/alpha\n[ \t]+beta/)}finally{e.destroy()}
 }
})
for(const listType of ['bulletList','orderedList','taskList'])test(`Enter and Shift+Enter continue nonempty ${listType} at the same level`,async()=>{
 const itemType=listType==='taskList'?'taskItem':'listItem'
 const list=(items:any[])=>({type:listType,attrs:listType==='orderedList'?{start:7}:undefined,content:items})
 const item=(text:string,nested=false)=>({type:itemType,attrs:listType==='taskList'?{checked:true}:undefined,content:[{type:'paragraph',...(text?{content:[{type:'text',text}]}:{})},...(nested?[list([{type:itemType,content:[{type:'paragraph',content:[{type:'text',text:'alpha'}]}]}])]:[])]})
 for(const shiftKey of [false,true])for(const sample of ['end','middle','nested']){
  const root=list([item(sample==='nested'?'outer':'alpha',sample==='nested')])
  const e=fixture({type:'doc',content:[root]} as any);await new Promise(r=>setTimeout(r,10))
  try{
   let position=3;e.state.doc.descendants((n,p)=>{if(n.isTextblock&&n.textContent==='alpha')position=p+1+(sample==='middle'?2:n.content.size)})
   e.commands.setTextSelection(position)
   const before=e.getJSON(),depth=e.state.selection.$from.depth
   const first=e.state.selection.$from.node(-1).attrs.id,checked=e.state.selection.$from.node(-1).attrs.checked
   key(e,'Enter',{shiftKey});e.state.doc.check()
   const selected=e.state.selection.$from,container=selected.node(-2)
   assert.equal(selected.depth,depth,sample)
   assert.equal(selected.parentOffset,0,sample)
   assert.equal(container.type.name,listType)
   assert.equal(container.childCount,2)
   assert.equal(container.firstChild!.attrs.id,first)
   assert.equal(container.firstChild!.attrs.checked,checked)
   if(listType==='taskList')assert.equal(selected.node(-1).attrs.checked,false)
   if(listType==='orderedList')assert.equal(container.attrs.start,7)
   assert.equal(e.state.doc.textContent,sample==='nested'?'outeralpha':'alpha')
   const split=e.getJSON();e.commands.insertContent('首')
   assert.ok(e.state.selection.$from.parent.textContent.startsWith('首'))
   assert.equal(e.state.selection.$from.depth,depth)
   e.commands.undo();assert.deepEqual(e.getJSON(),split)
   e.commands.undo();assert.deepEqual(e.getJSON(),before)
  }finally{e.destroy()}
 }
})
for(const listType of ['bulletList','orderedList','taskList'])test(`Enter and Shift+Enter remove empty ${listType} items without losing surrounding content`,async()=>{
 const itemType=listType==='taskList'?'taskItem':'listItem'
 const item=(text:string)=>({type:itemType,attrs:listType==='taskList'?{checked:true}:undefined,content:[{type:'paragraph',...(text?{content:[{type:'text',text}]}:{})}]})
 const list=(items:any[])=>({type:listType,content:items})
 for(const shiftKey of [false,true])for(const sample of ['only','middle','nested']){
  const blank=item('')
  const root=sample==='only'?list([blank]):sample==='middle'?list([item('before'),blank,item('after')]):list([{...item('outer'),content:[...item('outer').content,list([item('before'),blank,item('after')])]}])
  const e=fixture({type:'doc',content:[root]} as any);await new Promise(r=>setTimeout(r,10))
  try{
   let position=0;e.state.doc.descendants((n,p)=>{if(!position&&n.type.name==='paragraph'&&!n.content.size)position=p+1})
   e.commands.setTextSelection(position)
   const before=e.getJSON(),text=e.state.doc.textContent,id=e.state.selection.$from.node(-1).attrs.id
   key(e,'Enter',{shiftKey});e.state.doc.check()
   assert.equal(e.state.doc.textContent,text)
   assert.equal(e.state.selection.$from.depth,1,sample)
   assert.equal(e.state.selection.$from.parentOffset,0,sample)
   let removed=true;e.state.doc.descendants(n=>{if(n.attrs.id===id)removed=false});assert.ok(removed,sample)
   const exited=e.getJSON();e.commands.insertContent('首')
   assert.equal(e.state.selection.$from.parent.textContent,'首')
   e.commands.undo();assert.deepEqual(e.getJSON(),exited)
   e.commands.undo();assert.deepEqual(e.getJSON(),before)
  }finally{e.destroy()}
 }
})
test('whitespace and later blocks count as list item content',()=>{
 for(const listType of ['bulletList','orderedList','taskList'])for(const shiftKey of [false,true])for(const later of [false,true]){
  const itemType=listType==='taskList'?'taskItem':'listItem'
  const content=later?[{type:'paragraph'},{type:'paragraph',content:[{type:'text',text:'keep'}]}]:[{type:'paragraph',content:[{type:'text',text:' '}]}]
  const e=fixture({type:'doc',content:[{type:listType,content:[{type:itemType,content}]}]} as any)
  try{
   e.commands.setTextSelection(later?3:4);const text=e.state.doc.textContent
   key(e,'Enter',{shiftKey});e.state.doc.check()
   assert.equal(e.state.doc.firstChild!.childCount,2)
   assert.equal(e.state.selection.$from.node(-1).type.name,itemType)
   assert.equal(e.state.doc.textContent,text)
   if(later)assert.equal(e.state.doc.firstChild!.firstChild!.childCount,2)
  }finally{e.destroy()}
 }
})
test('list Enter shortcuts and native input respect readonly and IME composition',()=>{
 for(const listType of ['bulletList','orderedList','taskList'])for(const guard of ['readonly','composition']){
  const e=fixture('<p>alpha</p>');try{
   command(e,listType);e.commands.setTextSelection(8)
   if(guard==='readonly')e.setEditable(false);else e.view.dom.dispatchEvent(new dom.window.Event('compositionstart'))
   const before=e.getJSON()
   for(const shiftKey of [false,true])key(e,'Enter',{shiftKey,isComposing:guard==='composition'})
   for(const inputType of ['insertParagraph','insertLineBreak']){
    const input=new dom.window.InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true,isComposing:guard==='composition'})
    e.view.dom.dispatchEvent(input);assert.equal(input.defaultPrevented,false)
   }
   assert.deepEqual(e.getJSON(),before)
  }finally{e.destroy()}
 }
})
test('native paragraph and line-break input follow the same content-dependent list rules',()=>{
 for(const listType of ['bulletList','orderedList','taskList'])for(const inputType of ['insertParagraph','insertLineBreak']){
  const e=fixture('<p>alpha</p>');try{
   command(e,listType);e.commands.setTextSelection(8)
   const enter=()=>{const event=new dom.window.InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true});e.view.dom.dispatchEvent(event);assert.equal(event.defaultPrevented,true)}
   enter();assert.equal(e.state.doc.firstChild!.childCount,2)
   enter();assert.equal(e.state.doc.firstChild!.childCount,1);assert.equal(e.state.selection.$from.depth,1)
  }finally{e.destroy()}
 }
})
test('direct line-break input continues each list with one same-level marker',()=>{
 for(const [action,item] of [['bulletList','listItem'],['orderedList','listItem'],['taskList','taskItem']]){
  const e=fixture('<p>alpha</p>');try{
   command(e,action);e.commands.setTextSelection(8)
   const event=new dom.window.InputEvent('beforeinput',{inputType:'insertLineBreak',bubbles:true,cancelable:true})
   e.view.dom.dispatchEvent(event);assert.equal(event.defaultPrevented,true)
   assert.equal(e.state.selection.$from.node(-1).type.name,item)
   assert.equal(e.state.doc.firstChild!.childCount,2)
  }finally{e.destroy()}
 }
})
test('direct line-break input uses the same unindented break as Shift+Enter',()=>{
 for(const code of [false,true]) {
  const e=fixture(code?'<pre><code>text</code></pre>':'<p>text</p>')
  try {
   e.commands.setTextSelection(1);e.commands.insertContent('\t');e.commands.setTextSelection(6)
   const input=(isComposing:boolean)=>new dom.window.InputEvent('beforeinput',{inputType:'insertLineBreak',bubbles:true,cancelable:true,isComposing})
   const composing=input(true);e.view.dom.dispatchEvent(composing);assert.equal(composing.defaultPrevented,false)
   const event=input(false);e.view.dom.dispatchEvent(event);assert.equal(event.defaultPrevented,true)
   e.commands.insertContent('next')
   assert.equal(e.state.doc.firstChild!.textBetween(0,e.state.doc.firstChild!.content.size,'','\n'),'\ttext\nnext')
  } finally {e.destroy()}
 }
})
test('Tab inserts text in paragraphs, indents code, navigates table cells',()=>{
 const e=fixture();try{e.commands.setTextSelection(1);key(e,'Tab');assert.ok(e.getText().startsWith('\t'));e.commands.setContent('<pre><code>x</code></pre>');e.commands.setTextSelection(1);key(e,'Tab');assert.equal(e.state.doc.firstChild?.textContent,'  x');e.commands.setContent('<p></p>');command(e,'table',JSON.stringify({rows:2,cols:2}));const p=e.state.selection.from;key(e,'Tab');assert.ok(e.state.selection.from>p)}finally{e.destroy()}
})
test('plain paste strips clipboard and inherited marks, preserves blank lines, undoes',()=>{
 const e=fixture();try{e.commands.selectAll();e.commands.toggleBold();e.commands.setTextSelection(3);const before=e.getJSON();e.view.dispatch(closeHistory(e.state.tr));key(e,'v',{metaKey:true,shiftKey:true});const event={clipboardData:{types:['text/plain','text/html'],getData:(type:string)=>type==='text/plain'?'ONE\n\nTWO':'<b>ONE</b>'}} as ClipboardEvent;
 let handled=false;e.view.someProp('handlePaste',fn=>{if(fn(e.view,event,Slice.empty)){handled=true;return true}});assert.ok(handled);assert.match(e.getText(),/ONE\n\n\n\nTWO/);e.state.doc.descendants(n=>{if(n.isText&&/ONE|TWO/.test(n.text!))assert.equal(n.marks.length,0)});e.commands.undo();assert.deepEqual(e.getJSON(),before)
 }finally{e.destroy()}
})
test('mixed marks and blocks retain valid document through undo/redo',()=>{
 for(const action of ['bold','italic','strike','heading','bulletList','orderedList','taskList','blockquote','codeBlock','divider']){const e=fixture();try{e.commands.setTextSelection({from:1,to:6});command(e,action,action==='heading'?'2':undefined);e.state.doc.check();const after=e.getJSON();assert.ok(e.commands.undo(),action);assert.ok(e.commands.redo(),action);assert.deepEqual(e.getJSON(),after)}finally{e.destroy()}}
})
test('existing tables add/delete rows and columns, merge/split, delete and undo',()=>{
 const e=fixture('<p></p>');try{command(e,'table',JSON.stringify({rows:2,cols:2}));command(e,'addRow');command(e,'addColumn');assert.equal(tableInfo(e)?.rows,3);assert.equal(tableInfo(e)?.cols,3);command(e,'deleteRow');command(e,'deleteColumn');assert.equal(tableInfo(e)?.rows,2);assert.equal(tableInfo(e)?.cols,2);command(e,'selectRows',JSON.stringify({start:0,end:0}));command(e,'mergeCells');command(e,'splitCell');e.state.doc.check();const before=e.getJSON();command(e,'deleteTable');assert.equal(e.state.doc.firstChild?.type.name,'paragraph');e.commands.undo();assert.deepEqual(e.getJSON(),before)}finally{e.destroy()}
})

test('inserting a table from formatted text or pending formatting puts the caret in its first cell',()=>{
 for(const kind of ['caret','selection','stored marks']) {
  const e=fixture(kind==='stored marks'?'<p data-id="original"></p>':'<p data-id="original"><strong><span style="font-size: 24px; color: #0485f7">alpha</span></strong></p>')
  try {
   if(kind==='stored marks') {e.commands.toggleBold();applyTextFormat(e,'fontSize','24')}
   else e.commands.setTextSelection(kind==='selection'?{from:2,to:4}:3)
   const before=e.state.doc
   command(e,'table')
   const {doc,selection}=e.state
   doc.check()
   assert.equal(doc.textContent,kind==='caret'?'alpha':kind==='selection'?'aha':'',kind)
   const table=Array.from({length:doc.childCount},(_,i)=>doc.child(i)).find(n=>n.type.name==='table')!
   assert.equal(table.childCount,3,kind)
   assert.equal(table.marks.length,0,kind)
   assert.equal(selection.$from.parent,table.firstChild!.firstChild!.firstChild,kind)
   assert.equal(selection.$from.parentOffset,0,kind)
   assert.equal(tableInfo(e)?.cols,3,kind)
   assert.ok(e.commands.undo(),kind)
   assert.ok(e.state.doc.eq(before),kind)
  } finally {e.destroy()}
 }
})

test('rapid task deletions and immediate Enter are separate user actions',()=>{
 const e=fixture('<ul data-type="taskList"><li data-type="taskItem"><p></p></li><li data-type="taskItem"><p></p></li><li data-type="taskItem"><p></p></li></ul>');try{
  e.commands.setTextSelection(11);key(e,'Backspace');assert.equal(e.state.doc.firstChild?.childCount,2);
  key(e,'Backspace');assert.equal(e.state.doc.firstChild?.childCount,1);
  key(e,'Enter');assert.equal(e.state.doc.firstChild?.type.name,'paragraph');
 }finally{e.destroy()}
})
test('combined marks survive heading, lists, quote, undo and redo',async()=>{
 const e=fixture();await new Promise(resolve=>setTimeout(resolve,10));try{
  e.commands.setTextSelection({from:1,to:6});
  for(const action of ['bold','italic','strike','heading','bulletList','orderedList','blockquote']) {
   const before=e.getJSON();assert.doesNotThrow(()=>command(e,action),action);e.state.doc.check();const after=e.getJSON();
   command(e,'undo');assert.deepEqual(e.getJSON(),before,action);command(e,'redo');assert.deepEqual(e.getJSON(),after,action);
  }
  let marks:string[]=[];e.state.doc.descendants(n=>{if(n.isText&&n.text==='alpha')marks=n.marks.map(m=>m.type.name)});
  assert.deepEqual(marks.sort(),['bold','italic','strike']);
 }finally{e.destroy()}
})
test('list Tab nests and Shift-Tab lifts without losing text',()=>{
 for(const type of ['bulletList','orderedList','taskList']) {
  const e=fixture('<p>one</p><p>two</p>');try{
   e.commands.selectAll();command(e,type);let pos=0;e.state.doc.descendants((n,p)=>{if(n.isText&&n.text==='two')pos=p});e.commands.setTextSelection(pos);
   const before=e.getJSON();key(e,'Tab');assert.ok(e.state.selection.$from.depth>=5,type);key(e,'Tab',{shiftKey:true});assert.deepEqual(e.getJSON(),before,type);
  }finally{e.destroy()}
 }
})

test('native plain-text paste without keydown does not inherit active marks',()=>{
 const e=fixture();try{
  e.commands.selectAll();e.commands.toggleBold();e.commands.setTextSelection(3);
  e.commands.insertContent('typed');const before=e.getJSON();
  const event={clipboardData:{types:['text/plain'],getData:(type:string)=>type==='text/plain'?'plain':''}} as unknown as ClipboardEvent;
  let handled=false;e.view.someProp('handlePaste',fn=>{if(fn(e.view,event,Slice.empty)){handled=true;return true}});assert.ok(handled);
  e.state.doc.descendants(n=>{if(n.isText&&n.text?.includes('plain'))assert.equal(n.marks.length,0)});
  e.commands.undo();assert.deepEqual(e.getJSON(),before);
 }finally{e.destroy()}
})

test('desktop shortcuts and paste leave readonly content unchanged',()=>{
 const e=fixture();try{
  e.setEditable(false);const before=e.getJSON();key(e,'Tab');key(e,'Enter',{shiftKey:true});
  const event={clipboardData:{types:['text/plain'],getData:(type:string)=>type==='text/plain'?'plain':''}} as unknown as ClipboardEvent;
  e.view.someProp('handlePaste',fn=>fn(e.view,event,Slice.empty));assert.deepEqual(e.getJSON(),before);
 }finally{e.destroy()}
})

test('alignment survives a JSON round trip across headings and paragraphs, with one undo', () => {
  const editor = fixture('<h2>Title</h2><p>Text</p><pre><code>code</code></pre>')
  const reader = fixture()
  try {
    editor.commands.selectAll()
    const before = editor.getJSON()
    applyTextFormat(editor, 'textAlign', 'center')
    const aligned = editor.getJSON()
    reader.commands.setContent(aligned)
    assert.equal(reader.view.dom.querySelector('h2')?.style.textAlign, 'center')
    assert.equal(reader.view.dom.querySelector('p')?.style.textAlign, 'center')
    assert.equal(reader.view.dom.querySelector('pre')?.style.textAlign, '')
    assert.equal(editor.commands.setTextAlign('invalid'), false)
    editor.commands.undo()
    assert.deepEqual(editor.getJSON(), before)
    assert.equal(editor.commands.setTextAlign('justify'), true)
    assert.equal(editor.getJSON().content?.[0].attrs?.textAlign, 'justify')
  } finally { editor.destroy(); reader.destroy() }
})

test('toolbar block formatting consumes only its own selection scroll request', () => {
  const editor = fixture('<p>first</p><p>second</p>')
  const requests: boolean[] = []
  document.body.append(editor.view.dom.parentElement!)
  try {
    editor.view.focus()
    editor.view.setProps({ handleScrollToSelection(view) {
      requests.push(handleToolbarScroll(view))
      return true
    } })
    const selection = editor.state.selection.from
    executeToolbarCommand(editor, {
      documentId: 'test', sessionId: 'desktop', revision: 0, action: 'heading', value: '2',
    }, new Map())
    assert.equal(editor.state.selection.from, selection)
    assert.equal(editor.isActive('heading', {level: 2}), true)
    assert.deepEqual(requests, [true])
    editor.commands.scrollIntoView()
    assert.deepEqual(requests, [true, false])
    editor.commands.undo()
    assert.equal(editor.isActive('paragraph'), true)
  } finally {
    const host = editor.view.dom.parentElement
    editor.destroy()
    host?.remove()
  }
})

test('word count follows extracted text across nested blocks, edits and undo',()=>{
 const editor=fixture()
 try {
  editor.commands.setContent({type:'doc',content:[
   {type:'paragraph',content:[{type:'text',text:'中 文 '},{type:'yuInline',attrs:{kind:'status',label:'待办'}}]},
   {type:'fold',attrs:{label:' 标题 '},content:[
    {type:'paragraph',content:[{type:'text',text:'正文'}]},
    {type:'yuCard',attrs:{kind:'bookmark',label:'链接',detail:'网页 说明'}}]},
  ]})
  const check=()=>{
   const count=editorWordCount(editor.state.doc)
   assert.equal(count,extractText(editor.getJSON() as ContentNode).replace(/\s/g,'').length)
   return count
  }
  const before=check()
  assert.equal(before,14)
  editor.view.dispatch(closeHistory(editor.state.tr.insertText('新增 ',1)))
  assert.equal(check(),before+2)
  editor.commands.undo()
  assert.equal(check(),before)
 }finally{editor.destroy()}
})

test('highlight and cell contrast hints are render-only, including pasted and translucent fills',()=>{
 const e=fixture('<p><mark data-color="#fef08a">正文</mark></p><table><tr><th style="background-color:#123">标题</th><td style="background-color:#d6f5e5">浅底</td></tr></table>')
 try {
  const ink=(tag:string)=>e.view.dom.querySelector(tag)?.getAttribute('data-dark-ink')
  assert.equal(ink('mark'),'black')
  assert.equal(ink('td'),'black')
  assert.equal(ink('th'),'white')
  assert.deepEqual(backgroundInk('rgba(254, 163, 80, 0.25)'),{'data-light-ink':'black','data-dark-ink':'white'})
  assert.deepEqual(backgroundInk('#0000'),{})
  assert.doesNotMatch(JSON.stringify(e.getJSON()),/data-(light|dark)-ink/)
 }finally{e.destroy()}
})

test('IME backspace at the start of a nested task never lifts the item or schedules a delayed deletion',async()=>{
 const e=fixture()
 try {
  const item=(text:string,...children:any[])=>({type:'taskItem',content:[
   {type:'paragraph',content:[{type:'text',text}]},...children,
  ]})
  const tasks=(child:any)=>({type:'taskList',content:[child]})
  e.commands.setContent({type:'doc',content:[tasks(item('外层',tasks(item('内层'))))]})
  await new Promise(resolve=>setTimeout(resolve,10))
  e.state.doc.descendants((node,pos)=>{if(node.text==='内层')e.commands.setTextSelection(pos)})
  const before=e.state.doc
  const remove=(isComposing:boolean,cancelable:boolean)=>{
   const input=new dom.window.InputEvent('beforeinput',{inputType:'deleteContentBackward',bubbles:true,cancelable,isComposing})
   e.view.dom.dispatchEvent(input)
   return input.defaultPrevented
  }
  assert.equal(remove(true,true),false)
  e.view.dom.dispatchEvent(new dom.window.Event('compositionstart'))
  assert.equal(remove(false,true),false)
  assert.equal(remove(true,false),false)
  e.view.dom.dispatchEvent(new dom.window.Event('compositionend'))
  await new Promise(resolve=>setTimeout(resolve,80))
  assert.ok(e.state.doc.eq(before))
  assert.equal(remove(false,true),true)
  assert.equal(e.state.selection.$head.depth,1)
  assert.equal(e.state.doc.textContent,before.textContent)
 }finally{e.destroy()}
})
