import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {Editor} from '@tiptap/core'
import {extensions} from '../src/components/editorExtensions'
const dom=new JSDOM('<!doctype html><body></body>',{pretendToBeVisual:true})
for(const key of ['window','document','navigator','HTMLElement','Element','Node','MutationObserver','getComputedStyle','CustomEvent'])Object.defineProperty(globalThis,key,{configurable:true,value:(dom.window as any)[key]})
Object.assign(globalThis,{requestAnimationFrame:(f:any)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout})
Object.assign(dom.window,{matchMedia:()=>({matches:false})})
for(const level of [1,2,3,4,5,6])test(`Markdown ${level} hashes and space create heading ${level}`,async()=>{
 const editor=new Editor({element:document.createElement('div'),extensions:extensions.filter(e=>!['blockControls','knowledgeTools'].includes(e.name)),content:'<p></p>',editorProps:{handleScrollToSelection:()=>true}})
 await new Promise(r=>setTimeout(r,10))
 try{
  editor.commands.insertContent('#'.repeat(level))
  const {from,to}=editor.state.selection
  editor.view.someProp('handleTextInput',handler=>handler(editor.view,from,to,' ',()=>editor.state.tr.insertText(' ',from,to)))
  assert.equal(editor.state.doc.firstChild?.type.name,'heading')
  assert.equal(editor.state.doc.firstChild?.attrs.level,level)
  assert.equal(editor.state.doc.firstChild?.textContent,'')
  editor.commands.insertContent('标题')
  assert.match(editor.getHTML(),new RegExp(`<h${level}[^>]*>标题</h${level}>`))
  const content=editor.getJSON()
  editor.commands.setContent(content)
  assert.equal(editor.state.doc.firstChild?.attrs.level,level)

 }finally{editor.destroy()}
})

test('工具栏切换正文和六级标题时保留选区，各步独立撤销', async () => {
  const {applyParagraphStyle} = await import('../src/components/textFormat')
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: extensions.filter(e => !['blockControls','knowledgeTools'].includes(e.name)),
    content: '<p>标题切换</p>',
    editorProps: {handleScrollToSelection: () => true},
  })
  try {
    editor.commands.setTextSelection({from: 1, to: 3})
    for (const level of [1,2,3,4,5,6] as const) {
      applyParagraphStyle(editor, level)
      assert.equal(editor.state.doc.firstChild?.attrs.level, level)
      assert.deepEqual([editor.state.selection.from, editor.state.selection.to], [1,3])
    }
    applyParagraphStyle(editor, 0)
    assert.ok(editor.isActive('paragraph'))
    assert.ok(editor.commands.undo())
    assert.ok(editor.isActive('heading', {level: 6}))
    assert.ok(editor.commands.undo())
    assert.ok(editor.isActive('heading', {level: 5}))
    editor.setEditable(false)
    applyParagraphStyle(editor, 0)
    assert.ok(editor.isActive('heading', {level: 5}))
  } finally { editor.destroy() }
})
