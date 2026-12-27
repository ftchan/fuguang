import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { extensions, noteExtensions } from '../src/components/editorExtensions'
import { TableBoundarySelection } from '../src/components/editorBlockBoundary'
import { BlockBoundarySelection } from '../src/components/editorBlockSelection'
import { insertCard } from '../src/components/cardInsertion'

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
for (const key of ['window','document','navigator','HTMLElement','Element','Node','MutationObserver','getComputedStyle','CustomEvent']) Object.defineProperty(globalThis,key,{configurable:true,value:(dom.window as any)[key]})
Object.assign(globalThis,{requestAnimationFrame:(fn:any)=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window,{matchMedia:()=>({matches:false})})
const table = '<table><tbody><tr><td><p>cell</p></td><td><p>right</p></td></tr><tr><td><p>below</p></td><td><p>end</p></td></tr></tbody></table>'
function fixture(content: string) {
  return new Editor({ element:document.createElement('div'), extensions:extensions.filter(e=>!['blockControls','knowledgeTools'].includes(e.name)), content, editorProps:{handleScrollToSelection:()=>true} })
}
function key(editor:Editor,key:string,extra={}) {
  const event = new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra})
  editor.view.dispatchEvent(event); return event
}
function atTable(editor:Editor) {
  let pos = -1
  editor.state.doc.forEach((node,offset)=>{if(node.type.name==='table')pos=offset})
  return pos
}
function boundary(editor:Editor) { editor.view.dispatch(editor.state.tr.setSelection(new TableBoundarySelection(editor.state.doc.resolve(atTable(editor))))) }

for(const deletion of ['Backspace','Delete']) test(`${deletion} removes an empty first block and keeps the next content and undo`,async()=>{
  for(const first of ['<p></p>','<h2></h2>','<pre><code></code></pre>']) for(const next of ['<p>next</p>',table]) {
    const e=fixture(first+next); await new Promise(r=>setTimeout(r,10))
    try {
      e.commands.setTextSelection(1);const before=e.getJSON(),nextId=e.state.doc.child(1).attrs.id
      assert.equal(key(e,deletion).defaultPrevented,true)
      assert.equal(e.state.doc.firstChild!.attrs.id,nextId);assert.equal(e.state.doc.firstChild!.textContent,next===table?'cellrightbelowend':'next')
      if(next===table)assert.ok(e.state.selection instanceof TableBoundarySelection)
      else assert.equal(e.state.selection.from,1)
      e.state.doc.check();e.commands.undo();assert.deepEqual(e.getJSON(),before)
    }finally{e.destroy()}
  }
})

for(const deletion of ['Backspace','Delete'])test(`${deletion} at the table boundary deletes preceding graphemes and empty blocks without touching the table`,async()=>{
  const e=fixture('<p>before</p><p>A👨‍👩‍👧‍👦é</p>'+table);await new Promise(r=>setTimeout(r,10))
  try{
    const original=e.getJSON();const tableNode=e.state.doc.child(2).toJSON();boundary(e)
    for(const text of ['A👨‍👩‍👧‍👦','A','']){
      key(e,deletion);assert.equal(e.state.doc.child(1).textContent,text);assert.ok(e.state.selection instanceof TableBoundarySelection)
      assert.deepEqual(e.state.doc.child(2).toJSON(),tableNode)
    }
    key(e,deletion);assert.equal(e.state.doc.childCount,3);assert.equal(e.state.doc.firstChild!.textContent,'before')
    assert.ok(e.state.selection instanceof TableBoundarySelection);const removed=e.getJSON()
    key(e,deletion);assert.equal(e.state.doc.firstChild!.textContent,'befor');e.commands.undo();assert.deepEqual(e.getJSON(),removed)
    for(let i=0;i<4;i++)e.commands.undo()
    assert.deepEqual(e.getJSON(),original);assert.ok(e.state.selection instanceof TableBoundarySelection)
    e.commands.redo();assert.equal(e.state.doc.child(1).textContent,'A👨‍👩‍👧‍👦');e.state.doc.check()
  }finally{e.destroy()}
})

test('arrows reach the boundary from the preceding paragraph and first cell, and leave toward text or cells',async()=>{
  const e=fixture('<p>before</p>'+table);await new Promise(r=>setTimeout(r,10))
  try{
    const before=e.getJSON(),pos=atTable(e)
    e.commands.setTextSelection(pos-1);key(e,'ArrowRight');assert.ok(e.state.selection instanceof TableBoundarySelection);assert.equal(e.state.selection.from,pos)
    key(e,'ArrowRight');assert.ok(e.state.selection instanceof TextSelection);assert.equal(e.state.selection.from,pos+4)
    for(const arrow of ['ArrowLeft','ArrowUp']){
      e.commands.setTextSelection(pos+4);key(e,arrow);assert.ok(e.state.selection instanceof TableBoundarySelection)
      key(e,'ArrowDown');assert.equal(e.state.selection.from,pos+4)
    }
    boundary(e);key(e,'ArrowLeft');assert.equal(e.state.selection.from,pos-1)
    assert.deepEqual(e.getJSON(),before)
    e.commands.setTextSelection(pos+5);key(e,'ArrowLeft');assert.ok(!(e.state.selection instanceof TableBoundarySelection))
  }finally{e.destroy()}
})

test('a pointer in the table front gutter sets a boundary without inserting document content',async()=>{
  const e=fixture('<p>before</p>'+table);await new Promise(r=>setTimeout(r,10))
  try{
    const node=e.view.dom.querySelector('table')!,before=e.getJSON()
    node.getBoundingClientRect=()=>({left:80,top:100,right:380,bottom:220,width:300,height:120,x:80,y:100,toJSON(){}})
    for(const [clientX,clientY] of [[100,98],[75,110]]){
      const event=new dom.window.MouseEvent('mousedown',{clientX,clientY,button:0,bubbles:true,cancelable:true})
      e.view.dom.dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.ok(e.state.selection instanceof TableBoundarySelection)
    }
    assert.deepEqual(e.getJSON(),before)
  }finally{e.destroy()}
})

test('table boundaries map, serialize, restore bookmarks, accept text and undo back to the boundary',async()=>{
  const e=fixture('<p>before</p>'+table);await new Promise(r=>setTimeout(r,10))
  try{
    boundary(e);const selection=e.state.selection,bookmark=selection.getBookmark(),pos=selection.from
    assert.ok(Selection.fromJSON(e.state.doc,selection.toJSON()) instanceof TableBoundarySelection)
    const tr=e.state.tr.insertText('X',1)
    assert.equal(selection.map(tr.doc,tr.mapping).from,pos+1)
    assert.ok(bookmark.map(tr.mapping).resolve(tr.doc) instanceof TableBoundarySelection)
    const before=e.getJSON();e.view.dispatch(closeHistory(e.state.tr));e.commands.insertContent('new')
    assert.equal(e.state.doc.child(1).type.name,'paragraph');assert.equal(e.state.doc.child(1).textContent,'new');e.state.doc.check()
    e.commands.undo();assert.deepEqual(e.getJSON(),before);assert.ok(e.state.selection instanceof TableBoundarySelection)
    boundary(e);key(e,'Enter');assert.equal(e.state.doc.child(1).type.name,'paragraph');assert.equal(e.state.doc.child(1).textContent,'')
  }finally{e.destroy()}
})

test('direct native deletion inputs match both shortcuts and leave composition alone',async()=>{
  for(const inputType of ['deleteContentBackward','deleteContentForward']){
    const e=fixture('<p></p><p>before</p>'+table);await new Promise(r=>setTimeout(r,10))
    try{
      e.commands.setTextSelection(1)
      const send=(extra={})=>{const event=new dom.window.InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true,...extra});e.view.dom.dispatchEvent(event);return event}
      const before=e.getJSON();assert.equal(send({isComposing:true}).defaultPrevented,false);assert.deepEqual(e.getJSON(),before)
      assert.equal(send().defaultPrevented,true);assert.equal(e.state.doc.firstChild!.textContent,'before')
      boundary(e);assert.equal(send().defaultPrevented,true);assert.equal(e.state.doc.firstChild!.textContent,'befor')
      e.setEditable(false);const readonly=e.getJSON();send();assert.deepEqual(e.getJSON(),readonly)
    }finally{e.destroy()}
  }
})

test('native text input and IME start create their inline context before the table, with one undo',async()=>{
  for(const inputType of ['insertText','insertParagraph','insertLineBreak','compositionstart']){
    const e=fixture(table);await new Promise(r=>setTimeout(r,10))
    try{
      boundary(e);const before=e.getJSON(),savedTable=e.state.doc.firstChild!.toJSON()
      if(inputType==='compositionstart'){
        e.view.dom.dispatchEvent(new dom.window.CompositionEvent('compositionstart',{bubbles:true}))
        assert.equal(e.state.selection.from,1);assert.equal(e.state.selection.$from.parent.type.name,'paragraph')
        e.view.dispatch(e.state.tr.insertText('候选词'))
        e.view.dom.dispatchEvent(new dom.window.CompositionEvent('compositionend',{bubbles:true,data:'候选词'}))
      }else{
        const event=new dom.window.InputEvent('beforeinput',{inputType,data:inputType==='insertText'?'输入':null,bubbles:true,cancelable:true})
        e.view.dom.dispatchEvent(event);assert.equal(event.defaultPrevented,true)
      }
      assert.equal(e.state.doc.firstChild!.type.name,'paragraph')
      assert.equal(e.state.doc.firstChild!.textContent,inputType==='compositionstart'?'候选词':inputType==='insertText'?'输入':'')
      assert.deepEqual(e.state.doc.child(1).toJSON(),savedTable)
      e.commands.undo();assert.deepEqual(e.getJSON(),before);assert.ok(e.state.selection instanceof TableBoundarySelection)
    }finally{e.destroy()}
  }
})

test('first-block deletion preserves nonempty content, first-table boundaries, readonly and composition',async()=>{
  for(const first of ['<p> </p>','<p><br></p>','<p>text</p>']){
    const e=fixture(first+'<p>next</p>');await new Promise(r=>setTimeout(r,10))
    try{
      if(first==='<p> </p>')e.commands.setContent({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:' '}]},{type:'paragraph',content:[{type:'text',text:'next'}]}]})
      e.commands.setTextSelection(1);const before=e.getJSON();key(e,'Backspace');assert.deepEqual(e.getJSON(),before)
    }finally{e.destroy()}
  }
  const e=fixture('<p></p><p>next</p>');await new Promise(r=>setTimeout(r,10))
  try{
    e.commands.setTextSelection(1);const before=e.getJSON()
    e.setEditable(false);key(e,'Backspace');key(e,'Delete');assert.deepEqual(e.getJSON(),before)
    e.setEditable(true);e.view.dom.dispatchEvent(new dom.window.Event('compositionstart'));key(e,'Backspace');key(e,'Delete');assert.deepEqual(e.getJSON(),before)
  }finally{e.destroy()}
  const only=fixture(table);await new Promise(r=>setTimeout(r,10))
  try{
    boundary(only);const before=only.getJSON();key(only,'Backspace');key(only,'Delete');assert.deepEqual(only.getJSON(),before)
    only.commands.setTextSelection(4);assert.ok(!(only.state.selection instanceof TableBoundarySelection))
    assert.equal(only.state.selection.$from.node(1).type.name,'table')
  }finally{only.destroy()}
  const blank=fixture('<p></p>');try{key(blank,'Backspace');key(blank,'Delete');blank.state.doc.check();assert.equal(blank.state.doc.childCount,1);assert.equal(blank.state.doc.textContent,'')}finally{blank.destroy()}
})

test('note edit starts on the first visible heading and Backspace does not reactivate an older spacer', async () => {
  for (const count of [1, 6]) {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: noteExtensions.filter(e => !['blockControls', 'knowledgeTools'].includes(e.name)),
      content: '<p></p>'.repeat(count) + '<h1>08-19</h1><p></p><p></p><p>今天</p>',
      editorProps: { handleScrollToSelection: () => true },
    })
    await new Promise(r => setTimeout(r, 10))
    try {
      const start = 2 * count + 1
      const before = editor.getJSON()
      assert.equal(editor.state.doc.childCount, count + 4)
      assert.equal(editor.state.selection.from, start)
      assert.equal(editor.state.selection.$from.parent.textContent, '08-19')
      assert.equal(editor.view.dom.querySelectorAll('.editor-empty-spacer').length, count + 2)
      key(editor, 'Backspace')
      assert.equal(editor.state.doc.childCount, count + 3)
      assert.deepEqual(editor.state.selection.$from.parent.toJSON(), before.content![count])
      editor.commands.undo()
      assert.deepEqual(editor.getJSON(), before)
      key(editor, 'Enter')
      editor.commands.setTextSelection(start)
      const split = editor.getJSON()
      assert.equal(editor.view.dom.children[count].classList.contains('editor-empty-spacer'), false)
      key(editor, 'Backspace')
      assert.equal(editor.state.selection.from, start)
      assert.equal(editor.state.selection.$from.parent.textContent, '08-19')
      assert.equal(editor.state.doc.childCount, count + 4)
      editor.commands.undo()
      assert.deepEqual(editor.getJSON(), split)
    } finally { editor.destroy() }
  }
})

test('note Enter before a heading or its first paragraph shows the new line immediately', async () => {
  for (const [index, pos, text] of [[0, 1, '08-18'], [1, 8, '08-19'], [2, 15, '今天']] as const) {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: noteExtensions.filter(e => !['blockControls', 'knowledgeTools'].includes(e.name)),
      content: '<h2>08-18</h2><h2>08-19</h2><p>今天</p><p>下一行</p>',
      editorProps: { handleScrollToSelection: () => true },
    })
    await new Promise(r => setTimeout(r, 10))
    try {
      editor.commands.setTextSelection(pos)
      const before = editor.getJSON()
      const line = () => editor.view.dom.children[index]
      key(editor, 'Enter')
      assert.equal(editor.state.doc.childCount, 5)
      assert.equal(editor.state.doc.child(index).type.name, 'paragraph')
      assert.equal(editor.state.doc.child(index).content.size, 0)
      assert.equal(editor.state.selection.$from.parent.textContent, text)
      assert.equal(editor.state.selection.$from.parentOffset, 0)
      assert.equal(line().classList.contains('editor-break-spacer'), false)
      const split = editor.getJSON()
      editor.commands.setTextSelection(editor.state.doc.content.size - 1)
      assert.deepEqual(editor.getJSON(), split)
      assert.equal(line().classList.contains('editor-break-spacer'), false)
      editor.commands.undo()
      assert.deepEqual(editor.getJSON(), before)
      editor.commands.redo()
      assert.deepEqual(editor.getJSON(), split)
      assert.equal(line().classList.contains('editor-break-spacer'), false)
      editor.commands.setTextSelection(pos + 2)
      key(editor, 'Enter')
      assert.equal(editor.state.doc.childCount, 6)
      assert.equal(editor.view.dom.querySelectorAll('.editor-break-spacer').length, 0)
      editor.setEditable(false)
      assert.equal(line().classList.contains('editor-break-spacer'), true)
    } finally { editor.destroy() }
  }
})

test('note break spacers compact only inactive standalone breaks and preserve content and undo', async () => {
  const content = '<p>前</p><p style="line-height:1.74"><br></p><p>后</p>' +
    '<p style="line-height:1.74">甲<br>乙</p><p><br></p><p></p><p style="line-height:1.74"><br></p>'
  const editor = new Editor({
    element:document.createElement('div'),
    extensions:noteExtensions.filter(e=>!['blockControls','knowledgeTools'].includes(e.name)),
    content, editorProps:{handleScrollToSelection:()=>true},
  })
  await new Promise(r=>setTimeout(r,10))
  try {
    const count = () => editor.view.dom.querySelectorAll('.editor-break-spacer:not(.editor-edge-spacer)').length
    assert.equal(editor.view.dom.querySelectorAll('.editor-edge-spacer').length,3)
    assert.equal(editor.view.dom.querySelectorAll('.editor-edge-break').length,0)
    const before = editor.getJSON()
    assert.equal(count(),1)
    editor.commands.setTextSelection(5)
    assert.equal(count(),0)
    assert.deepEqual(editor.getJSON(),before)
    editor.commands.insertContent('输入')
    editor.commands.undo()
    assert.deepEqual(editor.getJSON(),before)
    editor.commands.setTextSelection(1)
    assert.equal(count(),1)
    editor.setEditable(false)
    editor.commands.setTextSelection(5)
    assert.equal(count(),1)
    assert.deepEqual(editor.getJSON(),before)
  } finally { editor.destroy() }
})

test('note spacing distinguishes groups, outer blanks, marked edge breaks and real content', async () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: noteExtensions.filter(e => !['blockControls','knowledgeTools'].includes(e.name)),
    content: '<h2></h2><p>甲</p><p></p><p></p><p>乙</p><p>&nbsp;</p><h2>标题<br></h2>' +
      '<p><strong><br>前<br>后</strong></p><blockquote><p>引文</p></blockquote><p></p>' +
      '<blockquote><p>引文</p></blockquote><pre><code>\ncode\n</code></pre><p></p>',
    editorProps:{handleScrollToSelection:()=>true},
  })
  await new Promise(r=>setTimeout(r,10))
  try {
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1)
    const before = editor.getJSON()
    const dom = editor.view.dom
    assert.equal(dom.querySelectorAll('.editor-group-spacer').length,2)
    assert.equal(dom.querySelectorAll('.editor-edge-spacer').length,3)
    assert.equal(dom.querySelectorAll('.editor-break-spacer').length,6)
    assert.equal(dom.querySelectorAll('br.editor-edge-break').length,2)
    assert.equal(dom.querySelectorAll('strong br:not(.editor-edge-break)').length,1)
    assert.equal(dom.querySelectorAll('pre .editor-edge-break').length,0)
    editor.commands.setTextSelection(1)
    assert.equal(dom.firstElementChild?.classList.contains('editor-break-spacer'),false)
    editor.commands.insertContent('新标题')
    editor.commands.undo()
    assert.deepEqual(editor.getJSON(),before)
    editor.commands.setContent('<p></p>')
    assert.equal(dom.querySelectorAll('.editor-break-spacer').length,0)
  } finally { editor.destroy() }
})

test('block cards leave a text caret, preserve split text and undo in independent steps', () => {
  for (const kind of ['file', 'media', 'math', 'board']) {
    for (const [text, offset] of [['', 0], ['前后', 0], ['前后', 1], ['前后', 2]] as const) {
      const editor = fixture('<p data-id="original">' + text + '</p>')
      try {
        editor.commands.setTextSelection(offset + 1)
        const before = editor.getJSON()
        const tr = closeHistory(editor.state.tr)
        const card = insertCard(tr, { kind, label: 'x' })
        assert.ok(card)
        editor.view.dispatch(tr)
        editor.view.dispatch(closeHistory(editor.state.tr))
        const { selection } = editor.state
        assert.ok(selection instanceof TextSelection && selection.empty)
        assert.equal(selection.$from.parentOffset, 0)
        assert.equal(selection.$from.parent.textContent, text.slice(offset))
        assert.equal(editor.state.doc.nodeAt(selection.from - 2)?.attrs.id, card.attrs.id)
        const inserted = editor.getJSON()
        editor.view.dispatch(editor.state.tr.insertText('字'))
        assert.equal(editor.state.doc.textContent, text.slice(0, offset) + '字' + text.slice(offset))
        editor.commands.undo()
        assert.deepEqual(editor.getJSON(), inserted)
        assert.equal(editor.state.selection.from, selection.from)
        editor.commands.undo()
        assert.deepEqual(editor.getJSON(), before)
        assert.equal(editor.state.selection.from, offset + 1)
        editor.commands.redo()
        assert.deepEqual(editor.getJSON(), inserted)
        assert.equal(editor.state.selection.from, selection.from)
      } finally { editor.destroy() }
    }
  }
})

test('clicking card edges places the caret without editing and undo restores the exact boundary', () => {
  const editor = fixture('<p></p>')
  const click = (element: HTMLElement, right: boolean) => {
    element.getBoundingClientRect = () => new dom.window.DOMRect(10, 0, 120, 30)
    element.dispatchEvent(new dom.window.MouseEvent('mousedown', {
      clientX: right ? 128 : 12, clientY: 15, bubbles: true, cancelable: true,
    }))
  }
  try {
    const tr = editor.state.tr
    insertCard(tr, { kind: 'file', label: '附件' })
    insertCard(tr, { kind: 'media', label: '媒体' })
    editor.view.dispatch(tr)
    const saved = editor.getJSON()
    for (const [index, right, pos] of [[0, false, 0], [0, true, 1], [1, false, 1], [1, true, 2]] as const) {
      click(editor.view.dom.querySelectorAll<HTMLElement>('.yu-card')[index], right)
      assert.deepEqual(editor.getJSON(), saved)
      assert.equal(editor.state.selection.from, pos)
      assert.ok(editor.state.selection instanceof BlockBoundarySelection)
      editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput', {
        inputType: 'insertText', data: '字', bubbles: true, cancelable: true,
      }))
      assert.equal(editor.state.doc.child(pos).textContent, '字')
      editor.commands.undo()
      assert.deepEqual(editor.getJSON(), saved)
      assert.ok(editor.state.selection instanceof BlockBoundarySelection)
      assert.equal(editor.state.selection.from, pos)
    }
    key(editor, 'ArrowRight')
    assert.equal(editor.state.selection.from, 3)
    editor.commands.insertContent({ type: 'yuInline', attrs: { kind: 'status', label: '状态' } })
    const status = editor.view.dom.querySelector<HTMLElement>('.yu-inline')!
    click(status, false)
    assert.equal(editor.state.selection.from, 3)
    click(status, true)
    assert.equal(editor.state.selection.from, 4)
    editor.setEditable(false)
    // Read-only clicks fall through to the browser. JSDOM has no layout.
    editor.view.posAtCoords = () => null
    click(status, false)
    assert.equal(editor.state.selection.from, 4)
  } finally { editor.destroy() }
})

test('card row whitespace and ArrowLeft reach the card end without adding a paragraph', () => {
  const editor = fixture('<p>原文</p>')
  try {
    const tr = editor.state.tr
    insertCard(tr, { kind: 'file', label: '附件' })
    editor.view.dispatch(tr)
    const saved = editor.getJSON()
    const card = editor.view.dom.querySelector<HTMLElement>('.yu-card')!
    card.getBoundingClientRect = () => new dom.window.DOMRect(10, 10, 120, 40)
    editor.view.dom.dispatchEvent(new dom.window.MouseEvent('mousedown', {
      clientX: 200, clientY: 30, bubbles: true, cancelable: true,
    }))
    assert.ok(editor.state.selection instanceof BlockBoundarySelection)
    assert.equal(editor.state.selection.from, 1)
    key(editor, 'ArrowRight')
    assert.equal(editor.state.selection.from, 2)
    key(editor, 'ArrowLeft')
    assert.ok(editor.state.selection instanceof BlockBoundarySelection)
    assert.equal(editor.state.selection.from, 1)
    assert.deepEqual(editor.getJSON(), saved)
    editor.view.dom.dispatchEvent(new dom.window.InputEvent('beforeinput', {
      inputType: 'insertText', data: '新', bubbles: true, cancelable: true,
    }))
    assert.equal(editor.state.doc.childCount, 2)
    assert.equal(editor.state.doc.child(1).textContent, '新原文')
    editor.commands.undo()
    assert.deepEqual(editor.getJSON(), saved)
    assert.ok(editor.state.selection instanceof BlockBoundarySelection)
  } finally { editor.destroy() }
})
