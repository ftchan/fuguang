import {Editor} from '@tiptap/core'
import {extensions} from '../src/components/editorExtensions'
import {executeEditorCommand} from '../src/components/editorCommands'
import '@yumo/design-tokens/fonts.css'
import '../src/index.css'
import '../src/theme-dark.css'
import '../src/desktop.css'
import '../src/palette-yuque.css'
import '@yumo/design-tokens/theme.css'
import '../src/production.css'
import '../src/workspace-ui.css'
import '../src/shadcn-workspace.css'
import '../src/hero-workspace.css'
import '../src/memo-stream.css'
import '../src/memo-design.css'
import '../src/profile-design.css'
import '../src/home-design.css'
import '../src/library-design.css'
import '../src/interaction-design.css'
import '../src/hero-design.css'
import '../src/settings-design.css'
import '../src/interaction-states.css'
import '@yumo/editor-core/blockControls.css'
import '../src/editor-design.css'
import '../src/editor-blocks.css'
const editor=new Editor({element:document.querySelector('#editor')!,extensions,content:'<p>第一段</p><p>第二段</p><pre><code>  code</code></pre>',onUpdate:({editor})=>{document.querySelector('#result')!.textContent=JSON.stringify(editor.getJSON(),null,2)}})
for(const action of ['bold','italic','strike','heading','bulletList','orderedList','taskList','blockquote','codeBlock','divider','table','addRow','addColumn','deleteRow','deleteColumn','deleteTable','undo','redo']){const button=document.createElement('button');button.textContent=action;button.onmousedown=e=>e.preventDefault();button.onclick=()=>{try{executeEditorCommand(editor,{action} as any,new Map())}catch(e){document.querySelector('#result')!.textContent=String(e)}};document.querySelector('#tools')!.append(button)}
document.body.style.cssText='margin:24px auto;min-width:0;width:calc(100% - 32px);max-width:900px;overflow:auto;font-size:16px;line-height:1.9';
editor.view.dom.setAttribute('aria-label','隔离编辑器');editor.view.dom.style.cssText='min-height:250px;padding:24px 48px;border:1px solid #ddd';

document.querySelector<HTMLElement>("#tools")!.style.cssText="display:flex;gap:6px;flex-wrap:wrap;margin:12px 0";
for(const button of document.querySelectorAll<HTMLElement>("#tools button")) button.style.cssText="padding:4px 8px;border:1px solid var(--color-line);border-radius:6px";
