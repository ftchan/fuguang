import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {BlockIdentity} from '../../packages/editor-core/src/blockIdentity'
import {richBlocks} from '../../packages/editor-core/src/richBlocks'
import {BlockControls} from '../../packages/editor-core/src/blockControls'
import {KnowledgeTools,setKnowledgeContext} from '../../packages/editor-core/src/knowledge'
const dom=new JSDOM('<!doctype html><body></body>',{pretendToBeVisual:true})
for(const key of ['window','document','navigator','HTMLElement','Element','Node','MutationObserver','getComputedStyle','CustomEvent'])Object.defineProperty(globalThis,key,{configurable:true,value:(dom.window as any)[key]})
Object.assign(globalThis,{requestAnimationFrame:(f:any)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window,{matchMedia:()=>({matches:false}),requestAnimationFrame:(f:any)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window.HTMLElement.prototype,{setPointerCapture(){},releasePointerCapture(){},hasPointerCapture(){return false},scrollIntoView(){},animate(){return {cancel(){}}}})
const pause=()=>new Promise(r=>setTimeout(r,20))
function fixture(outlineOpen=false,collapsedOutline=false,getToolbarBottom:(()=>number)|null=null){const mount=document.createElement('div');document.body.append(mount);const editor=new Editor({element:mount,editorProps:{handleScrollToSelection:()=>true},extensions:[StarterKit.configure({trailingNode:false}),BlockIdentity,BlockControls.configure({followSelection:true,getToolbarBottom}),KnowledgeTools.configure({outlineOpen,collapsedOutline})],content:'<h1>标题</h1><p>第一段</p><p>第二段</p>'});return editor}
function placeCaret(editor:Editor,node:Node){editor.commands.setTextSelection(editor.view.posAtDOM(node,0));editor.view.focus()}
const pointer=(target:EventTarget,type:string,x:number,y:number)=>target.dispatchEvent(new dom.window.PointerEvent(type,{bubbles:true,cancelable:true,button:0,pointerId:1,isPrimary:true,pointerType:'mouse',clientX:x,clientY:y}))
const box=(top:number,height:number)=>({left:80,top,width:500,height,right:580,bottom:top+height,x:80,y:top,toJSON(){}})
function dragFixture(editor:Editor){
 const nodes=Array.from(editor.view.dom.children) as HTMLElement[]
 const animations: {id:string|undefined;frames:any;options:any}[]=[]
 const getRect=dom.window.HTMLElement.prototype.getBoundingClientRect, animate=dom.window.HTMLElement.prototype.animate
 editor.view.dom.getBoundingClientRect=()=>box(100,120)
 dom.window.HTMLElement.prototype.getBoundingClientRect=function(){
  const index=Array.from(editor.view.dom.children).indexOf(this)
  return index>=0?box(100+index*40,32):getRect.call(this)
 }
 dom.window.HTMLElement.prototype.animate=function(frames,options){
  if (typeof options==='object'&&options.duration===220) animations.push({id:this.dataset.id,frames,options})
  return {cancel(){}} as Animation
 }
 Object.defineProperty(document,'elementFromPoint',{configurable:true,value:(x:number,y:number)=>x>=80&&y>=100&&y<=220?editor.view.dom:null})
 editor.view.posAtCoords=({top})=>{const pos=editor.view.posAtDOM(editor.view.dom,Math.min(2,Math.floor((top-100)/40)));return {pos,inside:pos}}
 return {nodes,animations,handle:document.querySelector<HTMLButtonElement>('.yumo-block-handle')!,ids:()=>editor.getJSON().content!.map(n=>n.attrs!.id),restore(){Object.assign(dom.window.HTMLElement.prototype,{getBoundingClientRect:getRect,animate})}}
}
test('gutter drag previews the block without editing, settles from the pointer, and undoes in one step',async()=>{
 const editor=fixture();await pause();const {nodes,animations,handle,ids,restore}=dragFixture(editor);try{
  const before=ids()
  placeCaret(editor,nodes[1]);await pause()
  pointer(nodes[2],'pointermove',100,190);await pause()
  pointer(handle,'pointerdown',60,150)
  pointer(document,'pointermove',60,148)
  assert.equal(document.querySelector('.yumo-block-preview'),null)
  pointer(document,'pointermove',63,117);await pause()
  const preview=document.querySelector<HTMLElement>('.yumo-block-preview')!
  assert.equal(preview.textContent,'第一段')
  assert.equal(preview.style.transform,'translate(83px, 107px)')
  assert.equal(preview.querySelector('[data-id]'),null)
  assert.equal(document.querySelector<HTMLElement>('.yumo-block-insertion')!.hidden,false)
  assert.deepEqual(ids(),before)
  pointer(document,'pointerup',63,117)
  assert.equal(document.querySelector('.yumo-block-drag-layer'),null)
  assert.deepEqual(ids(),[before[1],before[0],before[2]])
  assert.equal(editor.getText().startsWith('第一段'),true)
  assert.equal(animations.find(a=>a.id===before[1])?.frames[0].transform,'translate(3px, 7px)')
  assert.equal(animations.find(a=>a.id===before[0])?.options.duration,220)
  assert.ok(!animations.some(a=>a.id===before[2]))
  editor.commands.undo();assert.deepEqual(ids(),before)
 }finally{restore();editor.destroy()}
})
test('drag cancellation and release outside leave the document untouched; reduced motion skips settling',async()=>{
 const editor=fixture();await pause();const matchMedia=dom.window.matchMedia,{nodes,handle,animations,ids,restore}=dragFixture(editor)
 try{
  const before=ids()
  const start=async()=>{placeCaret(editor,nodes[0]);await pause();pointer(handle,'pointerdown',60,110);pointer(document,'pointermove',60,190);await pause()}
  await start();assert.equal(document.querySelector('.yumo-block-preview')?.textContent,'标题');document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
  assert.equal(document.querySelector('.yumo-block-drag-layer'),null);assert.deepEqual(ids(),before)
  await start();pointer(document,'pointerup',20,190);assert.deepEqual(ids(),before)
  Object.assign(dom.window,{matchMedia:(q:string)=>({matches:q.includes('prefers-reduced-motion')})})
  placeCaret(editor,nodes[0]);await pause();pointer(handle,'pointerdown',60,110);pointer(document,'pointerup',60,190)
  assert.deepEqual(ids(),[before[1],before[2],before[0]]);assert.deepEqual(animations,[])
 }finally{dom.window.matchMedia=matchMedia;restore();editor.destroy()}
})
test('the block handle stays outside the list marker gutter, including the first item',async()=>{
 const editor=fixture();try{
  editor.commands.setContent('<ul><li><p>列表首项</p></li></ul>');await pause()
  const list=editor.view.dom.querySelector('ul')!,item=list.querySelector('li')!,paragraph=item.querySelector('p')!
  list.getBoundingClientRect=()=>box(100,32)
  item.getBoundingClientRect=()=>({...box(100,32),left:106,x:106,width:474})
  placeCaret(editor,paragraph);await pause()
  const handle=document.querySelector<HTMLButtonElement>('.yumo-block-handle')!
  assert.equal(handle.style.left,'50px')
  assert.ok(parseFloat(handle.style.left)+26<list.getBoundingClientRect().left)
 }finally{editor.destroy()}
})
test('a quote child handle remains outside the quote border',async()=>{
 const editor=fixture();try{
  editor.commands.setContent('<blockquote><p>引用正文</p></blockquote>');await pause()
  const quote=editor.view.dom.querySelector('blockquote')!,paragraph=quote.querySelector('p')!
  quote.getBoundingClientRect=()=>box(100,52)
  paragraph.getBoundingClientRect=()=>({...box(110,32),left:99,x:99,width:481})
  placeCaret(editor,paragraph);await pause()
  const handle=document.querySelector<HTMLButtonElement>('.yumo-block-handle')!
  assert.equal(handle.style.left,'50px')
  assert.ok(parseFloat(handle.style.left)+26<quote.getBoundingClientRect().left)
 }finally{editor.destroy()}
})
test('the desktop handle follows the selection head and ignores pointer hover on other blocks',async()=>{
 const editor=fixture();await pause();const {nodes,handle,restore}=dragFixture(editor)
 try{
  placeCaret(editor,nodes[1]);await pause()
  const root=handle.parentElement!,top=handle.style.top,before=editor.getJSON(),from=editor.state.selection.from
  assert.equal(root.hidden,false)
  pointer(nodes[2],'pointermove',100,190);await pause()
  assert.equal(handle.style.top,top);assert.equal(editor.state.selection.from,from)
  // Even hovering the handle must not freeze keyboard/caret navigation.
  pointer(handle,'pointerenter',60,150)
  editor.commands.setTextSelection(editor.view.posAtDOM(nodes[2],0));await pause()
  assert.notEqual(handle.style.top,top)
  editor.commands.setTextSelection({from:editor.view.posAtDOM(nodes[2],0),to:editor.view.posAtDOM(nodes[0],0)});await pause()
  assert.equal(handle.getAttribute('aria-label'),'标题操作');assert.equal(handle.style.top,'102px')
  editor.commands.setNodeSelection(0);await pause()
  assert.equal(handle.getAttribute('aria-label'),'标题操作')
  assert.deepEqual(editor.getJSON(),before)
  editor.setEditable(false);await pause();assert.equal(root.hidden,true)
 }finally{restore();editor.destroy()}
})
test('scrolling a handle behind the sticky toolbar hides it until it fully clears the bar',async()=>{
 const editor=fixture(false,false,()=>103);await pause()
 const {nodes,handle,restore}=dragFixture(editor)
 try{
  placeCaret(editor,nodes[1]);await pause()
  const root=handle.parentElement!
  assert.equal(root.hidden,false)
  nodes[1].getBoundingClientRect=()=>box(100,32)
  editor.view.dom.dispatchEvent(new dom.window.Event('scroll'));await pause()
  assert.equal(root.hidden,true)
  nodes[1].getBoundingClientRect=()=>box(101,32)
  editor.view.dom.dispatchEvent(new dom.window.Event('scroll'));await pause()
  assert.equal(root.hidden,false)
  assert.equal(handle.style.top,'103px')
 }finally{restore();editor.destroy()}
})
test('an open block menu retains its selected block while selection and pointer move',async()=>{
 const editor=fixture();await pause();const {nodes,handle,restore}=dragFixture(editor)
 try{
  placeCaret(editor,nodes[1]);await pause();handle.click();await pause()
  const top=handle.style.top,menu=document.querySelector<HTMLElement>('.yumo-block-menu')!
  assert.equal(menu.hidden,false)
  editor.commands.setTextSelection(editor.view.posAtDOM(nodes[0],0))
  pointer(nodes[2],'pointermove',100,190);await pause()
  assert.equal(handle.style.top,top)
  const duplicate=Array.from(menu.querySelectorAll('button')).find(button=>button.textContent==='创建副本')!
  duplicate.click();await pause()
  assert.deepEqual(editor.getJSON().content!.map(n=>n.content?.[0]?.text),['标题','第一段','第一段','第二段'])
  assert.equal(menu.hidden,true)
  editor.commands.undo();assert.deepEqual(editor.getJSON().content!.map(n=>n.content?.[0]?.text),['标题','第一段','第二段'])
 }finally{restore();editor.destroy()}
})
test('outline only exposes headings; jump leaves content unchanged',async()=>{
 const editor=fixture();await pause();try{
  const clean=setKnowledgeContext(editor,{documentId:'test',version:'draft',open(){},copy:async()=>{},backlinks:async()=>[],reference:async()=>({status:'missing'} as any)})
  const panel=editor.view.dom.previousElementSibling as HTMLDetailsElement;panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'));await pause()
  assert.equal(panel.querySelector('summary')!.textContent,'大纲')
  assert.equal(panel.querySelectorAll('input').length,0)
  assert.deepEqual(Array.from(panel.querySelectorAll('nav button')).map(x=>x.textContent),['标题'])
  const before=JSON.stringify(editor.getJSON());(panel.querySelector('nav button') as HTMLButtonElement).click();assert.equal(JSON.stringify(editor.getJSON()),before)
  assert.doesNotMatch(panel.textContent!,/复制|嵌入|引用此/);clean()
 }finally{editor.destroy()}
})
test('desktop outline starts open, preserves collapse through edits, and refreshes heading levels on reopen',async()=>{
 const editor=fixture(true,true);await pause();try{
  const clean=setKnowledgeContext(editor,{documentId:'test',version:'draft',open(){},copy:async()=>{},backlinks:async()=>[],reference:async()=>({title:''})})
  const panel=editor.view.dom.previousElementSibling as HTMLDetailsElement
  assert.equal(panel.open,true)
  assert.deepEqual(Array.from(panel.querySelectorAll('nav button')).map(x=>x.textContent),['标题'])
  panel.open=false;panel.dispatchEvent(new dom.window.Event('toggle'))
  editor.commands.setContent('<h1>一级</h1><h2>二级</h2><h3>三级</h3><p>正文</p>')
  await new Promise(r=>setTimeout(r,300))
  assert.equal(panel.open,false)
  assert.equal(panel.querySelector('summary')!.getAttribute('aria-label'),'展开大纲')
  assert.deepEqual(Array.from(panel.querySelectorAll<HTMLElement>('.yumo-outline-line')).map(x=>x.dataset.level),['1','2','3'])
  assert.deepEqual(Array.from(panel.querySelectorAll('.yumo-outline-preview-row')).map(x=>x.textContent),['一级','二级','三级'])
  panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'))
  assert.deepEqual(Array.from(panel.querySelectorAll<HTMLButtonElement>('nav button')).map(x=>[x.textContent,x.dataset.level]),[['一级','1'],['二级','2'],['三级','3']])
  clean()
 }finally{editor.destroy()}
})

test('collapsed outline suppresses preview until the pointer leaves or focus moves away',async()=>{
 const editor=fixture(true,true);await pause();try{
  const clean=setKnowledgeContext(editor,{documentId:'test',version:'draft',open(){},copy:async()=>{},backlinks:async()=>[],reference:async()=>({title:''})})
  const panel=editor.view.dom.previousElementSibling as HTMLDetailsElement
  const summary=panel.querySelector('summary')!
  summary.click();await pause()
  assert.equal(panel.open,false)
  assert.equal(summary.dataset.previewBlocked,'true')
  summary.dispatchEvent(new dom.window.Event('pointerleave'))
  assert.equal(summary.dataset.previewBlocked,undefined)
  summary.click();await pause();summary.click();await pause()
  assert.equal(summary.dataset.previewBlocked,'true')
  summary.dispatchEvent(new dom.window.FocusEvent('blur'))
  assert.equal(summary.dataset.previewBlocked,undefined)
  summary.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}))
  assert.equal(summary.dataset.previewBlocked,'true')
  clean()
 }finally{editor.destroy()}
})

test('callout handle clears the outer border and follows the active paragraph', async () => {
 const mount = document.createElement('div')
 document.body.append(mount)
 const editor = new Editor({
  element: mount, extensions: [StarterKit, ...richBlocks(), BlockIdentity, BlockControls.configure({followSelection:true})],
  content: '<aside data-callout><p></p><p>第二段</p></aside><p>正文</p>',
  editorProps: {handleScrollToSelection:()=>true},
 })
 try {
  await pause()
  const aside = editor.view.dom.querySelector('aside')!
  aside.getBoundingClientRect = () => box(100,76)
  const handle = document.querySelector<HTMLButtonElement>('.yumo-block-handle')!
  Object.defineProperty(handle,'offsetWidth',{value:20})
  for (const [index, paragraph] of Array.from(aside.querySelectorAll('p')).entries()) {
   const top = 111 + index * 30
   paragraph.getBoundingClientRect = () => ({...box(top,24),left:95})
   placeCaret(editor,paragraph)
   await pause()
   assert.equal(handle.style.left,'56px')
   assert.equal(handle.style.top, (top-2)+'px')
   assert.ok(handle.hasAttribute('data-callout-handle'))
  }
  const next = aside.nextElementSibling!
  next.getBoundingClientRect = () => box(182,24)
  placeCaret(editor,next)
  await pause()
  assert.equal(handle.style.left,'50px')
  assert.equal(handle.hasAttribute('data-callout-handle'),false)
 } finally {editor.destroy();mount.remove()}
})
