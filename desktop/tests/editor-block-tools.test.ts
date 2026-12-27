import { slashQuery, matchesSlash } from '../src/components/slashCommands'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { extensions } from '../src/components/editorExtensions'
import { executeEditorCommand } from '../src/components/editorCommands'
import { tableInfo } from '../../packages/editor-core/src/tableEditing'
import { applyTextFormat, fontSizeError } from '../src/components/textFormat'
import { installContentSelection } from '../src/services/contentSelection'

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
for (const key of ['window','document','navigator','HTMLElement','Element','Node','MutationObserver','getComputedStyle','CustomEvent']) Object.defineProperty(globalThis,key,{configurable:true,value:(dom.window as any)[key]})
Object.assign(globalThis,{requestAnimationFrame:(fn:any)=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window,{matchMedia:()=>({matches:false}),requestAnimationFrame:(fn:any)=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout})
const pause = () => new Promise(resolve=>setTimeout(resolve,20))
function fixture(content:string,editable=true) {
  const host = document.createElement('div'); document.body.append(host)
  const editor = new Editor({ element:host, extensions:extensions.filter(e=>!['blockControls','knowledgeTools'].includes(e.name)), content, editable, editorProps:{handleScrollToSelection:()=>true} })
  return { editor, destroy(){editor.destroy();host.remove()} }
}
const command = (e:Editor,action:any,value?:string) => executeEditorCommand(e,{documentId:'fixture',sessionId:'test',revision:0,action,value},new Map())

test('code blocks highlight, expose language, persist name/theme and undo metadata independently',async()=>{
  const f=fixture('<pre><code class="language-javascript">const answer = "ready";</code></pre>'); await pause()
  try {
    const root=f.editor.view.dom.querySelector<HTMLElement>('.editor-code-block')!,language=root.querySelector<HTMLButtonElement>('[aria-label="代码语言"]')!,theme=root.querySelector<HTMLButtonElement>('[aria-label="代码块主题"]')!,name=root.querySelector<HTMLInputElement>('input')!
    assert.equal(language.dataset.value,'javascript');assert.ok(root.querySelector('.hljs-keyword'));assert.ok(root.querySelector('.hljs-string'))
    const before=f.editor.getJSON()
    name.focus();name.value='example.js';name.dispatchEvent(new dom.window.Event('input',{bubbles:true}));name.blur()
    assert.equal(f.editor.state.doc.firstChild!.attrs.codeName,'example.js')
    const named=f.editor.getJSON();f.editor.commands.updateAttributes('codeBlock',{codeTheme:'monokai'})
    assert.equal(root.dataset.codeTheme,'monokai');assert.equal(f.editor.state.doc.firstChild!.attrs.codeTheme,'monokai')
    f.editor.commands.undo();assert.deepEqual(f.editor.getJSON(),named)
    f.editor.commands.undo();assert.deepEqual(f.editor.getJSON(),before)
    f.editor.commands.redo();f.editor.commands.redo()
    const html=f.editor.getHTML();assert.match(html,/data-code-name="example.js"/);assert.match(html,/data-code-theme="monokai"/)
    const reopened=fixture(html,false);try {assert.equal(reopened.editor.state.doc.firstChild!.attrs.codeName,'example.js');assert.equal(reopened.editor.view.dom.querySelector<HTMLButtonElement>('[aria-label="代码块主题"]')!.disabled,true)}finally{reopened.destroy()}
    f.editor.commands.updateAttributes('codeBlock',{language:'python'});assert.equal(f.editor.state.doc.firstChild!.attrs.language,'python')
    assert.equal(f.editor.state.doc.firstChild!.textContent,'const answer = "ready";')
    command(f.editor,'codeBlock');assert.equal(f.editor.state.doc.firstChild!.type.name,'paragraph')
  }finally{f.destroy()}
})

test('new code blocks show a language and reject metadata mutations while composing or readonly',async()=>{
  const f=fixture('<p>code</p>');await pause()
  try {
    command(f.editor,'codeBlock');const select=f.editor.view.dom.querySelector<HTMLButtonElement>('[aria-label="代码语言"]')!
    assert.equal(select.dataset.value,'auto')
    const before=f.editor.getJSON();f.editor.view.dom.dispatchEvent(new dom.window.Event('compositionstart'))
    select.click();assert.equal(select.getAttribute('aria-expanded'),'false');assert.deepEqual(f.editor.getJSON(),before)
  }finally{f.destroy()}
})
test('code naming keeps Chinese IME confirmation in the input',async()=>{
 const f=fixture('<pre><code>code</code></pre>');await pause()
 try{
  const name=f.editor.view.dom.querySelector<HTMLInputElement>('.editor-code-name')!;name.focus()
  const confirming=new dom.window.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true});name.dispatchEvent(confirming)
  assert.equal(confirming.defaultPrevented,false);assert.equal(document.activeElement,name)
  name.value='代码示例';name.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(f.editor.state.doc.firstChild!.attrs.codeName,'代码示例')
  const enter=new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});name.dispatchEvent(enter)
  assert.equal(enter.defaultPrevented,true);assert.equal(document.activeElement,f.editor.view.dom)
 }finally{f.destroy()}
})

for(const method of ['button','Backspace','Delete'])test(`an image inside a quote can be removed with ${method} and restored by undo`,async()=>{
  const f=fixture('<p>before</p><blockquote><p>quote</p><img src="https://example.test/image.png" alt="image"><p>after</p></blockquote><p>end</p>');await pause()
  try{
    const before=f.editor.getJSON(),image=f.editor.view.dom.querySelector<HTMLElement>('.editor-image-block')!
    image.dispatchEvent(new dom.window.MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}))
    assert.ok(f.editor.state.selection instanceof NodeSelection);assert.equal((f.editor.state.selection as NodeSelection).node.type.name,'image')
    if(method==='button')image.querySelector<HTMLButtonElement>('button')!.click()
    else f.editor.view.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:method,bubbles:true,cancelable:true}))
    assert.equal(f.editor.view.dom.querySelector('img'),null)
    assert.equal(f.editor.state.doc.textContent,'beforequoteafterend');f.editor.state.doc.check()
    f.editor.commands.undo();assert.deepEqual(f.editor.getJSON(),before)
  }finally{f.destroy()}
})

test('table grips select rows/columns, extend ranges, preserve selection on right click and operate through the menu',async()=>{
  const f=fixture('<p></p>');await pause()
  const getRect=dom.window.HTMLElement.prototype.getBoundingClientRect
  const box=(x:number,y:number,width:number,height:number)=>({left:x,top:y,right:x+width,bottom:y+height,x,y,width,height,toJSON(){}})
  dom.window.HTMLElement.prototype.getBoundingClientRect=function(){
    if(this.tagName==='TABLE')return box(80,100,300,120)
    if(this.tagName==='TR')return box(80,100+(this as HTMLTableRowElement).rowIndex*40,300,40)
    if(['TD','TH'].includes(this.tagName))return box(80+(this as HTMLTableCellElement).cellIndex*100,100+(this.parentElement as HTMLTableRowElement).rowIndex*40,100*(this as HTMLTableCellElement).colSpan,40)
    return getRect.call(this)
  }
  try{
    command(f.editor,'table');f.editor.view.focus();await pause()
    const grip=(axis:string,index:number)=>Array.from(document.querySelectorAll<HTMLButtonElement>(`.editor-table-grip.${axis}`))[index]
    assert.equal(document.querySelectorAll('.editor-table-grip.row').length,3)
    assert.equal(document.querySelectorAll('.editor-table-grip.column').length,3)
    assert.equal(document.querySelectorAll('.editor-table-grip[aria-pressed=true]').length,0)
    grip('row',0).click();await pause();assert.equal(tableInfo(f.editor)?.selection,'row')
    assert.equal(document.querySelectorAll('.editor-table-grip[aria-pressed=true]').length,1)
    assert.equal(document.querySelectorAll('.editor-table-grip.column[aria-pressed=true]').length,0)
    grip('row',1).dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,shiftKey:true}));await pause()
    assert.equal(tableInfo(f.editor)?.rowStart,0);assert.equal(tableInfo(f.editor)?.rowEnd,1)
    const rightClick=()=>f.editor.view.dom.querySelector('th,td')!.dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:100}));rightClick()
    assert.equal(tableInfo(f.editor)?.rowEnd,1)
    const menu=document.querySelector<HTMLElement>('.editor-table-menu')!,click=(text:string)=>Array.from(menu.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===text)!.click()
    assert.equal(menu.hidden,false);click('删除所选行');await pause();assert.equal(tableInfo(f.editor)?.rows,1)
    f.editor.commands.undo();await pause();assert.equal(tableInfo(f.editor)?.rows,3)
    grip('column',1).click();await pause();assert.equal(tableInfo(f.editor)?.selection,'column')
    grip('column',1).dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:100}))
    click('右侧插入列');await pause();assert.equal(tableInfo(f.editor)?.cols,4)
    f.editor.commands.undo();await pause()
    for(const [label,rows,cols] of [['上方插入行',4,3],['下方插入行',4,3],['左侧插入列',3,4],['删除所选列',3,2]] as const){
      const before=f.editor.getJSON();rightClick();click(label);await pause()
      assert.equal(tableInfo(f.editor)?.rows,rows);assert.equal(tableInfo(f.editor)?.cols,cols)
      f.editor.commands.undo();await pause();assert.deepEqual(f.editor.getJSON(),before)
    }
    grip('row',0).click();await pause();rightClick()
    click('合并单元格');await pause();assert.equal(tableInfo(f.editor)?.canSplit,true)
    f.editor.view.dom.querySelector('th')!.dispatchEvent(new dom.window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:100,clientY:100}));click('拆分单元格');await pause();assert.equal(f.editor.view.dom.querySelectorAll('tr')[0].children.length,3)
    f.editor.commands.setTextSelection(4);f.editor.commands.insertContent('clear me');const filled=f.editor.getJSON()
    rightClick();click('清空所选内容');await pause();assert.equal(f.editor.state.doc.textContent,'')
    f.editor.commands.undo();assert.deepEqual(f.editor.getJSON(),filled)
    f.editor.setEditable(false);await pause();assert.equal(document.querySelectorAll('.editor-table-grip').length,0);assert.equal(menu.hidden,true)
  }finally{dom.window.HTMLElement.prototype.getBoundingClientRect=getRect;f.destroy()}
  assert.equal(document.querySelector('.editor-table-controls'),null)
})

test('font size validation is Chinese, accepts 12px and rejects smaller values without changing content',()=>{
 const f=fixture('<p>text</p>');try{
  f.editor.commands.selectAll();const before=f.editor.getJSON()
  assert.equal(fontSizeError('11.5'),'字号请输入 12–96 px');assert.equal(fontSizeError(''),'字号请输入 12–96 px')
  assert.throws(()=>applyTextFormat(f.editor,'fontSize','11'),/12–96 px/);assert.deepEqual(f.editor.getJSON(),before)
  applyTextFormat(f.editor,'fontSize','12');assert.equal(f.editor.getAttributes('textStyle').fontSize,'12px')
 }finally{f.destroy()}
})
test('a real table exit before another block compacts until the caret enters it',async()=>{
 const f=fixture('<table><tbody><tr><td><p>cell</p></td></tr></tbody></table><blockquote><p>quote</p></blockquote>');await pause()
 try{
  const exit=f.editor.view.dom.querySelector<HTMLElement>('.editor-table-exit')!
  assert.ok(exit);assert.equal(exit.classList.contains('editor-table-exit-active'),false)
  f.editor.commands.setTextSelection(f.editor.view.posAtDOM(exit,0));assert.equal(exit.classList.contains('editor-table-exit-active'),true)
  f.editor.commands.insertContent('续写');assert.equal(f.editor.view.dom.querySelector('.editor-table-exit'),null)
  assert.equal(f.editor.state.doc.textContent,'cell续写quote')
  f.editor.commands.undo();assert.ok(f.editor.view.dom.querySelector('.editor-table-exit'))
 }finally{f.destroy()}
})

test('global selection blocks chrome and native dragging while preserving editors, forms and reading content',()=>{
 const chrome=document.createElement('button');chrome.textContent='开始';const content=document.createElement('div');content.className='tiptap';content.textContent='正文';const field=document.createElement('input');const editable=document.createElement('div');editable.contentEditable='true';editable.setAttribute('contenteditable','true')
 document.body.append(chrome,content,field,editable);const cleanup=installContentSelection(document)
 const key=(el:HTMLElement)=>{const event=new dom.window.KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true,cancelable:true});el.dispatchEvent(event);return event}
 try{
  assert.equal(key(chrome).defaultPrevented,true);assert.equal(document.getSelection()?.toString(),'')
  assert.equal(key(content).defaultPrevented,true);assert.equal(document.getSelection()?.toString(),'正文')
  assert.equal(key(chrome).defaultPrevented,true);assert.equal(document.getSelection()?.toString(),'')
  assert.equal(key(field).defaultPrevented,false);assert.equal(key(editable).defaultPrevented,false)
  for(const type of ['selectstart','dragstart']){const outside=new dom.window.Event(type,{bubbles:true,cancelable:true});chrome.dispatchEvent(outside);assert.equal(outside.defaultPrevented,true);const inside=new dom.window.Event(type,{bubbles:true,cancelable:true});content.dispatchEvent(inside);assert.equal(inside.defaultPrevented,false)}
  chrome.draggable=true;const intentional=new dom.window.Event('dragstart',{bubbles:true,cancelable:true});chrome.dispatchEvent(intentional);assert.equal(intentional.defaultPrevented,false)
 }finally{cleanup();chrome.remove();content.remove();field.remove();editable.remove()}
})
test('reading select-all uses the document selection so copying excludes code controls',async()=>{
 const f=fixture('<p>read</p><pre><code class="language-javascript">const n = 1;</code></pre>',false);await pause()
 const cleanup=installContentSelection(document)
 try{
  f.editor.view.dom.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'a',metaKey:true,bubbles:true,cancelable:true}))
  assert.equal(f.editor.state.selection.from,0);assert.equal(f.editor.state.selection.to,f.editor.state.doc.content.size)
  assert.equal(f.editor.state.doc.textBetween(0,f.editor.state.doc.content.size,'\n').trimEnd(),'read\nconst n = 1;')
 }finally{cleanup();f.destroy()}
})

test('shell and nginx imported code have syntax decorations',async()=>{
 for(const [language,code] of [['shell','docker run \\\n  -e TOKEN="value"'],['nginx','server {\n listen 443 ssl;\n server_name example.com;\n}']]){
  const f=fixture(`<pre><code class="language-${language}">${code}</code></pre>`);await pause()
  try{assert.ok(f.editor.view.dom.querySelector(language === 'shell' ? '.hljs-string' : '[class*="hljs-"]'),language);assert.equal(f.editor.state.doc.lastChild?.type.name,'paragraph')}finally{f.destroy()}
 }
})
test('final code has an editable exit on opening and after insertion, readonly remains unchanged',async()=>{
 const f=fixture('<pre><code>last</code></pre>');await pause()
 try{
  assert.equal(f.editor.state.doc.lastChild?.type.name,'paragraph')
  f.editor.commands.setTextSelection(f.editor.state.doc.content.size-1);f.editor.commands.insertContent('后续正文')
  assert.equal(f.editor.state.doc.lastChild?.textContent,'后续正文');assert.equal(f.editor.state.doc.firstChild?.textContent,'last')
  f.editor.commands.undo();assert.equal(f.editor.state.doc.lastChild?.textContent,'')
 }finally{f.destroy()}
 const read=fixture('<pre><code>last</code></pre>',false);await pause();try{assert.equal(read.editor.state.doc.childCount,1)}finally{read.destroy()}
})
test('image resizing previews only, commits dimensions once, supports cancel and undo',async()=>{
 const f=fixture('<p>before</p><img src="https://example.test/a.png" width="200" height="100"><p>after</p>');await pause()
 try{
 const image=f.editor.view.dom.querySelector('img')!,handle=f.editor.view.dom.querySelector('.editor-image-resize')!
 image.getBoundingClientRect=()=>({width:200,height:100} as DOMRect)
 Object.defineProperty(image.parentElement!.parentElement!,'clientWidth',{value:600,configurable:true})
 const pointer=(target:EventTarget,type:string,x:number)=>target.dispatchEvent(new dom.window.MouseEvent(type,{button:0,clientX:x,bubbles:true,cancelable:true}))
 const before=f.editor.getJSON()
 pointer(handle,'pointerdown',200);pointer(document,'pointermove',320);assert.deepEqual(f.editor.getJSON(),before);assert.equal(image.style.width,'320px')
 pointer(document,'pointerup',320)
 const node=f.editor.state.doc.child(1);assert.equal(node.attrs.width,320);assert.equal(node.attrs.height,160)
 f.editor.commands.undo();assert.deepEqual(f.editor.getJSON(),before)
 pointer(handle,'pointerdown',200);pointer(document,'pointermove',400);pointer(document,'pointercancel',400);assert.deepEqual(f.editor.getJSON(),before);assert.equal(image.style.width,'')
 const reopened=fixture(f.editor.getHTML(),false);try{assert.equal(reopened.editor.state.doc.child(1).attrs.width,200);assert.equal((reopened.editor.view.dom.querySelector('.editor-image-resize') as HTMLButtonElement).hidden,true)}finally{reopened.destroy()}
 }finally{f.destroy()}
})

test('named themes are grouped, default to GitHub Light and preserve legacy appearance without rewriting',async()=>{
 for(const [saved,expected,mode] of [['','github-light','light'],['auto','github-light','light'],['light','github-light','light'],['dark','github-dark','dark'],['monokai','monokai','dark']]) {
  const f=fixture(`<pre ${saved ? `data-code-theme="${saved}"` : ''}><code>const n = 1</code></pre>`);await pause()
  try{
   const root=f.editor.view.dom.querySelector<HTMLElement>('.editor-code-block')!
   const select=root.querySelector<HTMLButtonElement>('[aria-label="代码块主题"]')!
   assert.equal(root.dataset.codeTheme,expected);assert.equal(root.dataset.codeMode,mode)
   assert.equal(select.tagName,'BUTTON');assert.equal(select.getAttribute('aria-haspopup'),'menu');assert.equal(select.dataset.value,expected)
   assert.equal(f.editor.state.doc.firstChild!.attrs.codeTheme,saved||'github-light')
   assert.equal(root.querySelector('.editor-code-language-label')?.textContent,'自动识别')
  }finally{f.destroy()}
 }
})

test('language controls preserve long labels separately from their arrow and are buttons',async()=>{
 const label='custom-language-with-a-very-long-name'
 const f=fixture(`<pre><code class="language-${label}">sample</code></pre>`);await pause()
 try{
 const control=f.editor.view.dom.querySelector<HTMLButtonElement>('[aria-label="代码语言"]')!
 assert.equal(control.tagName,'BUTTON');assert.equal(control.title,label)
 assert.equal(control.querySelector('.editor-code-language-label')?.textContent,label)
 assert.ok(control.querySelector('.editor-code-language-arrow'))
 assert.equal(control.getAttribute('aria-haspopup'),'menu')
 }finally{f.destroy()}
})

test('image errors show a placeholder without changing source or dimensions and recover on load',async()=>{
 const f=fixture('<img src="https://example.test/unavailable.png" width="800" height="600">',false);await pause()
 try {
  const before=f.editor.getJSON(), image=f.editor.view.dom.querySelector('img')!, block=image.parentElement!
  image.dispatchEvent(new dom.window.Event('error'))
  assert.equal(block.dataset.imageState,'error')
  assert.equal((block.querySelector('.editor-image-placeholder') as HTMLElement).hidden,false)
  assert.match(block.textContent!,/图片暂时无法显示/)
  assert.deepEqual(f.editor.getJSON(),before)
  image.dispatchEvent(new dom.window.Event('load'))
  assert.equal(block.dataset.imageState,'ready')
  assert.equal((block.querySelector('.editor-image-placeholder') as HTMLElement).hidden,true)
  assert.deepEqual(f.editor.getJSON(),before)
 } finally {f.destroy()}
})

test('table header menu and alignment keep the caret or text range inside the current cell', async () => {
  const f = fixture('<table><tr><td><p>大师的</p></td><td><p>另一个</p></td></tr></table>')
  const { editor } = f
  await pause()
  try {
    const cell = () => editor.view.dom.querySelector('td,th')!
    const start = editor.view.posAtDOM(cell().querySelector('p')!, 0)
    const open = (target: Element) => target.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    editor.commands.setTextSelection(start + 3)
    open(cell())
    assert.equal(editor.state.selection.head, start + 3)
    Array.from(document.querySelectorAll<HTMLButtonElement>('.editor-table-menu button')).find(b => b.textContent === '切换表头')!.click()
    await pause()
    assert.equal(cell().tagName, 'TH')
    for (const align of ['center', 'right', 'left']) {
      applyTextFormat(editor, 'textAlign', align)
      assert.equal(cell().querySelector('p')!.style.textAlign, align)
      assert.equal(editor.state.selection.head, start + 3)
    }
    editor.commands.setTextSelection({from: start + 1, to: start + 3})
    const range = editor.state.selection
    open(cell())
    assert.ok(editor.state.selection.eq(range))
    open(cell().nextElementSibling!)
    assert.equal(tableInfo(editor)?.colStart, 1)
  } finally { f.destroy() }
})

test('slash command range stays in the current text block and preserves adjacent text', () => {
  const f = fixture('<p>上文</p><p>内容／表格后文</p>')
  try {
    const from = f.editor.state.doc.firstChild!.nodeSize + 3
    f.editor.commands.setTextSelection(from + 1)
    assert.deepEqual(slashQuery(f.editor.state), { from, to: from + 1, query: '' })
    f.editor.commands.setTextSelection(from + 3)
    assert.deepEqual(slashQuery(f.editor.state, from), { from, to: from + 3, query: '表格' })
    assert.equal(slashQuery(f.editor.state, 1), undefined)
    f.editor.commands.deleteRange({ from, to: from + 3 })
    assert.equal(f.editor.state.doc.lastChild!.textContent, '内容后文')
  } finally { f.destroy() }
})

test('slash commands ignore dates, paths, links, code and non-empty selections', () => {
  const f = fixture('<p></p>')
  try {
    for (const content of ['<p>2026/</p>', '<p>https://</p>', '<p>src/</p>', '<p><code>/</code></p>',
      '<p><a href="https://example.org">/</a></p>', '<pre><code>/</code></pre>']) {
      f.editor.commands.setContent(content)
      f.editor.commands.setTextSelection(f.editor.state.doc.firstChild!.nodeSize - 1)
      assert.equal(slashQuery(f.editor.state), undefined, content)
    }
    f.editor.commands.setContent('<p>/</p>')
    f.editor.commands.setTextSelection({ from: 1, to: 2 })
    assert.equal(slashQuery(f.editor.state), undefined)
  } finally { f.destroy() }
})

test('slash search accepts Chinese labels, groups and English aliases', () => {
  assert.ok(matchesSlash('标题', '段落', 'H4', 'h4'))
  assert.ok(matchesSlash('高亮', '高亮块', '蓝', 'callout'))
  assert.ok(matchesSlash('TASK', '常用格式', '待办', 'todo'))
  assert.ok(matchesSlash('table', '常用格式', '表格', 'table'))
  assert.equal(matchesSlash('table', '常用格式', '图片', 'image'), false)
})

test('附件按真实大小显示，保留原始说明、来源和独立查看事件', () => {
  const f = fixture('<p></p>')
  try {
    for (const [label,size,expected] of [
      ['文档.pdf', 2516582, 'PDF · 2.4 MB'], ['比赛.lakebook', 880640, 'Lakebook · 860 KB'],
      ['空文件', 0, '文件 · 0 B'], ['资料.zip', null, 'ZIP'],
    ] as const) {
      f.editor.commands.setContent({type:'doc',content:[{type:'yuCard',attrs:{
        kind:'file',label,file:{size},detail:'本地附件',url:'https://example.org/source',
      }}]})
      const card = f.editor.view.dom.querySelector('.yu-card')!
      assert.equal(card.querySelector('div')?.textContent, expected)
      assert.equal(f.editor.getJSON().content?.[0].attrs?.detail, '本地附件')
      const actions:string[] = []
      const listen = (event:Event) => actions.push((event as CustomEvent).detail.type)
      f.editor.view.dom.addEventListener('yu-card-action', listen)
      const button = card.querySelector('button')!
      assert.equal(button.getAttribute('aria-label'), '查看附件 ' + label)
      button.click()
      card.querySelector('a')!.click()
      f.editor.view.dom.removeEventListener('yu-card-action', listen)
      assert.deepEqual(actions,['file','url'])
    }
  } finally { f.destroy() }
})
