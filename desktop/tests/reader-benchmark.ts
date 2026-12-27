// Manual, isolated benchmark. This entry is not included in the packaged app.
import {Editor} from '@tiptap/core';
import {extensions} from '../src/components/RichDocument';
import {optimizeReaderText} from '@yumo/editor-core/readerRendering.ts';
import '@yumo/design-tokens/fonts.css';
const style=document.createElement('style');style.textContent="body{font-family:var(--app-font);margin:0}article{width:696px;margin:40px auto;font-size:16px;line-height:2}p{margin:0 0 16px}.tiptap{outline:none}";document.head.append(style);
const text='长文档验收。记录阅读、思考与知识整理中的具体问题，保留中文换行和段落结构。'.repeat(4);
const sample={type:'doc',content:Array.from({length:1500},(_,i)=>({type:'paragraph',attrs:{id:`p-${i}`},content:[{type:'text',text:`${i+1}. ${text}`}]}))};
let editor:Editor|undefined,cleanup=()=>{};
const frame=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve));
(window as any).runReaderBenchmark=async(optimized:boolean)=>{
 cleanup();editor?.destroy();document.getElementById('reader')!.replaceChildren();window.scrollTo(0,0);await document.fonts.ready;await frame();
 const start=performance.now();editor=new Editor({element:document.getElementById('reader')!,extensions,content:sample,editable:false});if(optimized)cleanup=optimizeReaderText(editor.view.dom,16,2,false);await frame();await frame();const firstReadableMs=performance.now()-start;
 const intervals:number[]=[];let previous=await frame();for(let i=0;i<120;i++){window.scrollBy(0,320);const now=await frame();intervals.push(now-previous);previous=now;}
 intervals.sort((a,b)=>a-b);return {optimized,paragraphs:1500,characters:text.length*1500,firstReadableMs:Math.round(firstReadableMs),scrollFrameP95Ms:Math.round(intervals[Math.floor(intervals.length*.95)]*10)/10,framesOver32ms:intervals.filter(v=>v>32).length,contentVisibilitySupported:CSS.supports('content-visibility','auto')};
};
