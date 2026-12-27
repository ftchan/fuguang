import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { Editor } from '@tiptap/core'
import { Slice } from '@tiptap/pm/model'
import { extensions, noteExtensions } from '../src/components/editorExtensions'
const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
for (const key of ['window','document','navigator','HTMLElement','Element','Node','MutationObserver','getComputedStyle','CustomEvent']) Object.defineProperty(globalThis,key,{configurable:true,value:(dom.window as any)[key]})
Object.assign(globalThis,{requestAnimationFrame:(f:any)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window,{matchMedia:()=>({matches:false})})
function fixture(content='<p></p>', config=extensions) {return new Editor({element:document.createElement('div'),extensions:config.filter(e=>!['blockControls','knowledgeTools'].includes(e.name)),content,editorProps:{handleScrollToSelection:()=>true}})}
function paste(e:Editor,text:string,html?:string) {
 const event={clipboardData:{types:html?['text/plain','text/html']:['text/plain'],getData:(type:string)=>type==='text/plain'?text:type==='text/html'?html??'':''}} as ClipboardEvent
 let handled=false;e.view.someProp('handlePaste',fn=>{if(fn(e.view,event,Slice.empty)){handled=true;return true}});return handled
}
const sample = '我有一台腾讯云的服务器。\n\n# 生成证书\n首先是**获得免费的 HTTPS 安全证书**。\n\n<img src="https://cdn.nlark.com/example.png" width="892.8" title="" crop="0,0,1,1" id="u195a6ac8" class="ne-image">\n\n# 编写命令\n\n```shell\ndocker run \\\n    --rm \\\n    -e TENCENTCLOUD_SECRET_ID="YOUR SECRET ID"\n```\n\n需要注意 `TENCENTCLOUD_SECRET_ID`。\n\n```nginx\nserver {\n  listen 443 ssl http2;\n}\n```\n\n# 定期更新\n\n```bash\ncrontab -e\n```'
test('Yuque Markdown pastes headings, marks, HTML image and exact fenced code in one undo step',async()=>{
 const e=fixture();await new Promise(r=>setTimeout(r,10));try{
 const before=e.getJSON();assert.ok(paste(e,sample));e.state.doc.check()
 const nodes:any[]=[];e.state.doc.descendants(n=>{nodes.push(n)})
 assert.equal(nodes.filter(n=>n.type.name==='heading').length,3)
 assert.ok(nodes.some(n=>n.marks.some((m:any)=>m.type.name==='bold')))
 assert.ok(nodes.some(n=>n.marks.some((m:any)=>m.type.name==='code')))
 const img=nodes.find(n=>n.type.name==='image');assert.equal(img.attrs.src,'https://cdn.nlark.com/example.png');assert.notEqual(img.attrs.id,'u195a6ac8')
 const code=nodes.filter(n=>n.type.name==='codeBlock');assert.deepEqual(code.map(n=>n.attrs.language),['shell','nginx','bash']);assert.equal(code[0].textContent,'docker run \\\n    --rm \\\n    -e TENCENTCLOUD_SECRET_ID="YOUR SECRET ID"')
 const after=e.getJSON();e.commands.undo();assert.deepEqual(e.getJSON(),before);e.commands.redo();assert.deepEqual(e.getJSON(),after)
 }finally{e.destroy()}
})
test('explicit plain paste and code blocks retain Markdown source',()=>{
 for(const code of [false,true]){const e=fixture(code?'<pre><code></code></pre>':'<p></p>');try{
 if(!code)e.view.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'v',metaKey:true,shiftKey:true,bubbles:true}))
 paste(e,'# 标题\n**加粗**');assert.equal(e.state.doc.firstChild?.type.name,code?'codeBlock':'paragraph');assert.match(e.getText(),/# 标题/);assert.match(e.getText(),/\*\*加粗\*\*/)
 }finally{e.destroy()}}
})
test('rich HTML remains on normal paste path, readonly and composing do not mutate',()=>{
 const e=fixture();try{assert.equal(paste(e,'普通文字','<p><strong>普通文字</strong></p>'),false);e.setEditable(false);assert.equal(paste(e,sample),false);e.setEditable(true);e.view.input.composing=true;assert.equal(paste(e,sample),false)}finally{e.destroy()}
})
test('Markdown sanitizes active HTML and unsafe URLs while preserving lists and tables',()=>{
 const e=fixture();try{
 paste(e,'# 标题\n\n<script>alert(1)</script>\n\n<img src="javascript:alert(1)" onerror="alert(2)">\n\n<img src="https://example.com/a.png" onerror="alert(3)">\n\n[链接](javascript:alert%281%29)\n\n- [x] 完成\n- [ ] 待办\n\n| A | B |\n| --- | --- |\n| 1 | 2 |')
 const html=e.getHTML();assert.doesNotMatch(html,/script|onerror|javascript|alert/);assert.match(html,/data-type="taskList"/);assert.match(html,/data-checked="true"/);assert.match(html,/<table/);e.state.doc.check()
 }finally{e.destroy()}
})

for(const modifier of ['metaKey','ctrlKey']) test(`${modifier}+V parses Markdown even with HTML clipboard content`,async()=>{
 const e=fixture();await new Promise(r=>setTimeout(r,10));try{
 const before=e.getJSON()
 e.view.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'v',[modifier]:true,bubbles:true}))
 assert.ok(paste(e,'# 标题\n\n**加粗**','<div># 标题</div><div><b>**加粗**</b></div>'))
 assert.equal(e.state.doc.firstChild?.type.name,'heading')
 assert.equal(e.state.doc.textContent,'标题加粗')
 assert.ok(e.getHTML().includes('<strong>加粗</strong>'))
 e.commands.undo();assert.deepEqual(e.getJSON(),before)
 }finally{e.destroy()}
})

test('complete user document through the DOM paste event',async()=>{
 const {readFileSync}=await import('node:fs')
 const source=readFileSync(new URL('./fixtures/yuque-certificate.md',import.meta.url),'utf8')
 const e=fixture();await new Promise(r=>setTimeout(r,10));try{
 const event=new dom.window.Event('paste',{bubbles:true,cancelable:true})
 Object.defineProperty(event,'clipboardData',{value:{types:['text/plain','text/html'],files:[],getData:(type:string)=>type==='text/plain'?source:type==='text/html'?'<pre>'+source.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre>':''}})
 e.view.dom.dispatchEvent(event)
 assert.ok(event.defaultPrevented)
 const counts:Record<string,number>={};e.state.doc.descendants(n=>{counts[n.type.name]=(counts[n.type.name]??0)+1})
 assert.equal(counts.heading,3);assert.equal(counts.image,4);assert.equal(counts.codeBlock,3)
 assert.equal(e.state.doc.firstChild?.textContent,source.split('\n')[0])
 e.commands.undo();assert.equal(e.state.doc.textContent,'')
 }finally{e.destroy()}
})

test('note URL paste resolves only the new card, persists metadata and preserves undo', async () => {
  const url = 'https://example.org/article?a=1#section'
  const requests: string[] = []
  const e = fixture('<p>前后</p>', noteExtensions)
  const native = globalThis as any
  native.isTauri = true
  ;(window as any).__TAURI_INTERNALS__ = { invoke: async (cmd:string, args:any) => {
    requests.push(cmd + ' ' + args.url)
    return '<title>网页的真实标题</title><meta name="description" content="简介文字">'
  }}
  try {
    await new Promise(r => setTimeout(r, 10))
    e.commands.setTextSelection(2)
    const before = e.getJSON()
    assert.ok(paste(e, url, '<a href="'+url+'">'+url+'</a>'))
    assert.deepEqual(requests, ['bookmark_html ' + url])
    assert.equal(e.state.selection.$from.parent.textContent,'后')
    const pos = e.state.selection.from
    await new Promise(r => setTimeout(r, 10))
    assert.equal(e.state.selection.from,pos)
    const card = e.state.doc.child(1)
    assert.equal(card.type.name,'yuCard')
    assert.equal(card.attrs.url,url)
    assert.equal(card.attrs.label,'网页的真实标题')
    assert.equal(card.attrs.detail,'简介文字')
    e.state.doc.check()
    const after = e.getJSON()
    e.commands.undo()
    assert.deepEqual(e.getJSON(),before)
    e.commands.redo()
    assert.deepEqual(e.getJSON(),after)
    assert.equal(requests.length,1)
  } finally {
    delete native.isTauri
    delete (window as any).__TAURI_INTERNALS__
    e.destroy()
  }
})
test('standalone links leave a typing paragraph, other paste paths stay unchanged', () => {
  const url = 'https://example.org/news'
  for (const content of ['<p></p>', '<p>正文</p>', '<ul><li><p></p></li></ul>', '<blockquote><p></p></blockquote>']) {
    const e = fixture(content, noteExtensions)
    try {
      e.commands.focus('end')
      assert.ok(paste(e, url))
      assert.ok(e.view.dom.querySelector('.bookmark-link'),content+JSON.stringify(e.getJSON()))
      assert.equal(e.state.selection.$from.parent.type.name,'paragraph')
      e.state.doc.check()
    } finally { e.destroy() }
  }
  for (const mode of ['memo','plain','code','mixed','multiple','credentials','selected']) {
    const e = fixture(mode==='code'?'<pre><code></code></pre>':'<p>文字</p>',mode==='memo'?extensions:noteExtensions)
    try {
      if (mode==='plain') e.view.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'v',metaKey:true,shiftKey:true,bubbles:true}))
      if (mode==='selected') e.commands.setTextSelection({from:1,to:3})
      paste(e,mode==='mixed'?'文字 '+url:mode==='multiple'?url+'\n'+url:mode==='credentials'?'https://user:pass@example.org':url)
      assert.equal(e.view.dom.querySelector('.bookmark-link'),null)
    } finally { e.destroy() }
  }
})
test('reuses the same note’s imported preview without copying the opaque source', () => {
  const e = fixture('<p></p>', noteExtensions)
  const url = 'https://example.org/imported'
  try {
    const detail = { title: '标题', desc: '原文摘要', url }
    const source = JSON.stringify({ name:'bookmarklink', value:{ detail } })
    e.commands.setContent({type:'doc', content:[
      {type:'yuCard',attrs:{kind:'bookmark',url,label:url,source}}, {type:'paragraph'}
    ]})
    e.commands.setTextSelection(2)
    paste(e,url)
    const card=e.state.doc.child(1)
    assert.equal(card.attrs.label,detail.title)
    assert.equal(card.attrs.detail,detail.desc)
    assert.equal(card.attrs.source,'')
    assert.notEqual(card.attrs.id,e.state.doc.firstChild?.attrs.id)
  } finally { e.destroy() }
})
test('a completed request cannot restore an undone bookmark or change later typing', async () => {
  const e = fixture('<p></p>', noteExtensions)
  const native = globalThis as any
  native.isTauri = true
  let resolve!: (html:string)=>void
  const pending = new Promise<string>(done=>{resolve=done})
  ;(window as any).__TAURI_INTERNALS__ = { invoke: () => pending }
  try {
    paste(e,'https://example.org/delayed')
    assert.ok(e.view.dom.querySelector('.yu-card button:disabled'))
    e.commands.undo()
    e.commands.insertContent('继续写')
    const before=e.getJSON()
    resolve('<title>旧链接</title><meta name="description" content="延迟摘要">')
    await new Promise(r=>setTimeout(r,10))
    assert.deepEqual(e.getJSON(),before)
  } finally {
    delete native.isTauri
    delete (window as any).__TAURI_INTERNALS__
    e.destroy()
  }
})
