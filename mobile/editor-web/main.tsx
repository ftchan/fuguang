import {mapView} from './mindMap';
import { noteSpacing } from './noteSpacing';
import {richBlocks} from '@yumo/editor-core/richBlocks.ts'
import { FontSize } from '@tiptap/extension-text-style';
import { KnowledgeTools, DocumentReference, setKnowledgeContext, jumpToBlock } from '@yumo/editor-core/knowledge.ts';
import '@yumo/editor-core/knowledge.css';
import { TextAlignment } from '@yumo/editor-core/textAlignment.ts'
import { BlockIdentity } from '@yumo/editor-core/blockIdentity.ts';
import { optimizeReaderText } from '../src/editor/readerRendering';
import { ensureTableParagraphs, tableParagraphPlugin, tableInfo } from '../src/editor/tableEditing';
import { executeEditorCommand, formatState } from '../src/editor/commands';
import type {} from '@tiptap/extension-bold';
import type {} from '@tiptap/extension-italic';
import type {} from '@tiptap/extension-strike';
import type {} from '@tiptap/extension-link';
import type {} from '@tiptap/extension-list';
import type {} from '@tiptap/extension-blockquote';
import type {} from '@tiptap/extensions';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { initialReaderPresentation, type ReaderPresentation } from '../src/editor/ReaderPresentation';
import { createRoot } from 'react-dom/client';
import { EditorContent, useTenTap, TenTapStartKit, BridgeExtension } from '@10play/tentap-editor';
import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/core';
import { TableKit } from '@tiptap/extension-table';
import CodeBlock from '@tiptap/extension-code-block';
import HorizontalRule from '@tiptap/extension-horizontal-rule';
import Image from '@tiptap/extension-image';
import { handleListEnter, insertSoftBreak, editorBeforeInput } from '@yumo/editor-core/listEnter.ts';
import { taskEditorKey, mobileKeyDown, consumeInferredTaskEnter } from '../src/editor/taskKeys';
import { Plugin } from '@tiptap/pm/state';
import type { EditorRequest } from '../src/editor/bridge';

const knowledgeRequests = new Map<string, { resolve(value: any): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
let knowledgeSequence = 0;
function knowledgeRequest(action: string, payload: object = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    const requestId = String(++knowledgeSequence);
    const timer = setTimeout(() => { knowledgeRequests.delete(requestId); reject(new Error('引用请求超时，请重试')); }, 10000);
    knowledgeRequests.set(requestId, { resolve, reject, timer });
    window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-knowledge', requestId, action, ...payload }));
  });
}
let themeTimer: ReturnType<typeof setTimeout> | undefined;
const assets = new Map<string, string>();
const inputRulePlugins = new WeakMap<Editor, Editor['state']['plugins']>();
const AssetImage = Image.extend({
  addAttributes() { return { ...this.parent?.(), assetId: { default: null }, hash: { default: null, rendered: false } }; },
  renderHTML({ HTMLAttributes }) {
    const src = assets.get(HTMLAttributes.assetId) ?? '';
    return ['img', mergeAttributes(HTMLAttributes, { src, alt: HTMLAttributes.alt || '本地图片' })];
  },
});
const paintedReaders = new WeakSet<Editor>();
const ShiyeExtension = Extension.create({
  name: 'shiye',
  priority: 1100,
  addKeyboardShortcuts() { return { Enter: () => consumeInferredTaskEnter(this.editor.view) || handleListEnter(this.editor), 'Shift-Enter': () => insertSoftBreak(this.editor), Backspace: () => taskEditorKey(this.editor.view, 'Backspace') }; },
  addProseMirrorPlugins() { return [
    ...(this.options.presentation.memo ? [] : [noteSpacing(() => this.editor.options.editable && this.editor.isFocused)]),
    tableParagraphPlugin(() => this.editor.isEditable), new Plugin({ props: { attributes: state => ({
      'data-empty-task': String(state.doc.childCount === 1 && state.doc.firstChild?.type.name === 'taskList' &&
        state.doc.firstChild.childCount === 1 && state.doc.firstChild.firstChild?.childCount === 1 &&
        !state.doc.firstChild.firstChild.attrs.checked && state.doc.firstChild.firstChild.firstChild?.type.name === 'paragraph' &&
        state.doc.firstChild.firstChild.firstChild.content.size === 0),
      'data-memo-empty': String(state.doc.childCount === 1 && state.doc.firstChild?.type.name === 'paragraph' && state.doc.firstChild.content.size === 0) }), handleDOMEvents: { beforeinput: (view,event) => editorBeforeInput(this.editor,view,event), keydown: (view,event) => mobileKeyDown(this.editor,view,event) } } })]; },
  addOptions: () => ({ assets: {} as Record<string, string>, dark: false, presentation: {} as ReaderPresentation, viewState: {} as { scrollTop?: number; from?: number; to?: number } }),
  onBeforeCreate() {
    Object.entries(this.options.assets).forEach(([id, uri]) => assets.set(id, String(uri)));
    document.body.classList.toggle('dark', this.options.dark);
    document.body.classList.toggle('memo-mode', !!this.options.presentation.memo);
    document.body.classList.toggle('inline-memo', !!this.options.presentation.inlineMemo);
    if (this.options.presentation.reading) {
      document.body.style.setProperty('--reader-size', `${Number(this.options.presentation.fontSize) || 15}px`);
      document.body.style.setProperty('--reader-line', String(Number(this.options.presentation.lineHeight) || 2.05));
    }
  },
  onCreate() {
    if(this.options.presentation.memo&&!this.options.presentation.documentId){
      const report=()=>{
        if(!this.editor.isDestroyed&&!this.editor.view.composing)
          window.ReactNativeWebView?.postMessage(JSON.stringify({type:'memo-draft',payload:this.editor.getJSON()}));
      };
      this.editor.on('update',report);
      const commit=()=>requestAnimationFrame(report);
      const dom=this.editor.view.dom;
      dom.addEventListener('compositionend',commit);
      this.editor.on('destroy',()=>dom.removeEventListener('compositionend',commit));
    }
    if (this.editor.isEditable) this.editor.commands.command(({ tr }) => { ensureTableParagraphs(tr); return true; });
    requestAnimationFrame(() => {
      let previousTools = '';
      const sendTools = () => {
        const state = { plainEmpty: this.editor.state.doc.childCount === 1 && this.editor.state.doc.firstChild?.type.name === 'paragraph' && this.editor.state.doc.firstChild.content.size === 0, heading1: this.editor.isActive('heading', { level: 1 }), heading2: this.editor.isActive('heading', { level: 2 }), ...Object.fromEntries(['bold','italic','strike','bulletList','orderedList','taskList','blockquote','link','codeBlock','table'].map(name => [name, this.editor.isActive(name)])), canUndo: this.editor.can().undo(), canRedo: this.editor.can().redo() };
        const encoded = JSON.stringify(state);
        if (encoded !== previousTools) { previousTools = encoded; window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-tools', payload: state })); }
      };
      if (this.editor.isEditable) { this.editor.on('selectionUpdate', sendTools); this.editor.on('transaction', sendTools); sendTools(); }
      const scroller = document.querySelector('#root > div');
      if (scroller) scroller.scrollTop = this.options.viewState.scrollTop ?? 0;
      let timer: ReturnType<typeof setTimeout>;
      const save = () => {
        if (this.options.presentation.reading && !paintedReaders.has(this.editor)) return;
        clearTimeout(timer);
        timer = setTimeout(() => window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-view', payload: { scrollTop: scroller?.scrollTop ?? 0, from: this.editor.state.selection.from, to: this.editor.state.selection.to } })), 200);
      };
      scroller?.addEventListener('scroll', save, { passive: true });
      const revealCaret = () => requestAnimationFrame(() => {
        if (!this.editor.isFocused || !scroller) return;
        const inset = parseFloat(document.body.style.getPropertyValue('--occluded-bottom')) || 0;
        if (!inset) return;
        const caret = this.editor.view.coordsAtPos(this.editor.state.selection.head);
        const bottom = scroller.getBoundingClientRect().bottom - inset - 12;
        if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom;
      });
      this.editor.on('selectionUpdate', revealCaret); this.editor.on('update', revealCaret);
      this.editor.on('selectionUpdate', save);
      this.editor.on('destroy', () => { clearTimeout(timer); scroller?.removeEventListener('scroll', save); });
      if (this.editor.isEditable && this.options.viewState.from !== undefined) {
        const max = this.editor.state.doc.content.size;
        this.editor.commands.setTextSelection({ from: Math.min(max, this.options.viewState.from), to: Math.min(max, this.options.viewState.to ?? this.options.viewState.from) });
      }
    });
  },
  addExtensions() { return [
    TableKit.configure({ table: { resizable: false, allowTableNodeSelection: true }  }), CodeBlock.extend({addAttributes(){return {...this.parent?.(),codeName:{default:'',rendered:false},codeTheme:{default:'github-light',rendered:false}}}}), HorizontalRule,
    AssetImage, DocumentReference('documentLink'), DocumentReference('documentEmbed'),
    BlockIdentity, FontSize, TextAlignment, ...richBlocks(false,undefined,mapView),
    KnowledgeTools,
  ]; },
});

const WebBridge = new BridgeExtension({
  tiptapExtension: ShiyeExtension,
  onBridgeMessage(editor, message, reply) {
    if (message.type !== 'shiye-request') return false;
    const payload = message.payload as EditorRequest & { messageId: string };
    const { action, value, assetId, from, to, documentId, sessionId, revision } = payload;
    const result = { documentId, sessionId, revision };
    try {
      if (action === 'knowledgeReply') {
        const response = JSON.parse(value || '{}'), request = knowledgeRequests.get(response.requestId);
        if (request) { clearTimeout(request.timer); knowledgeRequests.delete(response.requestId); response.error ? request.reject(new Error(response.error)) : request.resolve(response.value); }
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: result } }); return true;
      }
      if (action === 'jumpBlock') {
        if (!value || !jumpToBlock(editor, value)) throw new Error('目标块不存在于当前版本中');
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: result } }); return true;
      }
      if (action === 'viewState') {
        const state = JSON.parse(value || '{}');
        requestAnimationFrame(() => { const scroller = document.querySelector('#root > div'); if (scroller && Number.isFinite(state.scrollTop)) scroller.scrollTop = Math.max(0, state.scrollTop); });
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: result } }); return true;
      }
      if (action === 'assets') {
        const resolved = JSON.parse(value || '{}');
        Object.entries(resolved).forEach(([id, uri]) => { if (typeof uri === 'string' && uri.startsWith('data:image/')) assets.set(id, uri); });
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: result } });
        return true;
      }
      if (action === 'presentation') {
        const presentation = JSON.parse(value || '{}');
        if (document.body.classList.contains('dark') !== !!presentation.dark) {
          document.body.classList.add('theme-transition'); clearTimeout(themeTimer);
          themeTimer = setTimeout(() => document.body.classList.remove('theme-transition'), 360);
        }
        document.body.classList.toggle('dark', !!presentation.dark);
        editor.setOptions({ enableInputRules: presentation.markdownShortcuts !== false, editorProps: { ...editor.options.editorProps, attributes: { ...((typeof editor.options.editorProps.attributes === 'object' && editor.options.editorProps.attributes) || {}), spellcheck: String(!!presentation.spellcheck) } } });
        if (!inputRulePlugins.has(editor)) inputRulePlugins.set(editor, editor.state.plugins.filter(plugin => plugin.spec.isInputRules));
        const rules = inputRulePlugins.get(editor)!, enabled = presentation.markdownShortcuts !== false;
        const active = editor.state.plugins.some(plugin => plugin.spec.isInputRules);
        if (rules.length && active !== enabled) editor.view.updateState(editor.state.reconfigure({ plugins: enabled ? [...editor.state.plugins, ...rules] : editor.state.plugins.filter(plugin => !plugin.spec.isInputRules) }));
        document.body.style.setProperty('--reader-size', `${Number(presentation.fontSize) || 15}px`);
        document.body.style.setProperty('--reader-line', String(Number(presentation.lineHeight) || 2.05));
        document.body.style.setProperty('--occluded-bottom', `${Math.max(0, Number(presentation.occludedBottom) || 0)}px`);
        window.dispatchEvent(new CustomEvent('shiye-presentation', { detail: { ...presentation, ...result } }));
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: result } });
        return true;
      }
      // Wait for the IME to commit before snapshotting or mutating content.
      if (action === 'formatInfo') {
        if (editor.view.composing) throw new Error('请先确认当前输入的候选词');
        if (!editor.isEditable) throw new Error('当前正文不可编辑');
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: { ...result, format: formatState(editor) } } });
        return true;
      }
      if (action === 'snapshot') {
        if (editor.view.composing) throw new Error('请先确认当前输入的候选词，再保存');
        reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: { ...result, payload: editor.getJSON(), text: editor.getText() } } });
        return true;
      }
      if(action==='insertReference'){
        if(!editor.isEditable||editor.view.composing) throw Error('请先确认文字输入并进入编辑状态');
        const node=JSON.parse(value||'{}');
        const chain=editor.chain().focus();
        if(from!=null&&to!=null)chain.setTextSelection({from,to});
        if(!chain.insertContent(node).run())throw Error('无法在当前位置插入');
      }else if (action !== 'tableInfo') executeEditorCommand(editor, {...payload,action}, assets);
      reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: { ...result, table: tableInfo(editor) ?? null } } });
    } catch (error) {
      reply({ type: 'shiye-reply', payload: { messageId: payload.messageId, content: { ...result, error: String(error) } } });
    }
    return true;
  },
});

function WebEditor() {
  const [presentation, setPresentation] = useState<ReaderPresentation>(() => initialReaderPresentation(window.bridgeExtensionConfigMap));
  const [draftTitle, setDraftTitle] = useState(presentation.title || '');
  const titleInput = React.useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = titleInput.current;
    if (!input) return;
    const fit = () => {
      input.style.height = '0px';
      input.style.height = `${input.scrollHeight}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      window.removeEventListener('resize', fit);
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [draftTitle, presentation.editingHeader, presentation.reading]);
  useEffect(() => { if (document.activeElement?.getAttribute('aria-label') !== '笔记标题') setDraftTitle(presentation.title || ''); }, [presentation.title]);
  useEffect(() => {
    const update = (event: Event) => setPresentation((event as CustomEvent).detail);
    window.addEventListener('shiye-presentation', update);
    return () => window.removeEventListener('shiye-presentation', update);
  }, []);
  const editor = useTenTap({
    bridges: [...TenTapStartKit.filter(bridge => bridge.name !== 'image'), WebBridge],
    tiptapOptions: { editorProps: {
      attributes: { spellcheck: 'false' },
      handleClick: (view: { posAtDOM(node: globalThis.Node, offset: number): number }, _position: number, event: MouseEvent) => {
        const target = event.target instanceof Element ? event.target : null;
        const image = target?.closest('img[assetid]');
        const link = target?.closest('a[href]');
        if (link && !image && editor?.isEditable) return false;
        if (image || link) {
          const message = image ? { type: 'shiye-image', payload: { assetId: image.getAttribute('assetid'), position: view.posAtDOM(image, 0) } }
            : { type: 'shiye-link', payload: { href: link?.getAttribute('href') } };
          window.ReactNativeWebView?.postMessage(JSON.stringify(message));
          return true;
        }
        return false;
      },
      transformPastedHTML: (html: string) => html
        .replace(/<(script|style|iframe|object)[\s\S]*?<\/\1>/gi, '')
        .replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(?:javascript|file):/gi, 'blocked:'),
    } },
  });
  useLayoutEffect(() => {
    if (!editor || !presentation.reading) return;
    const root = editor.view.dom;
    const state = editor.extensionManager.extensions.find(extension => extension.name === 'shiye')?.options.viewState;
    let cleanup = () => {};
    let width = 0;
    const update = () => {
      const nextWidth = root.clientWidth;
      if (nextWidth === width) return;
      width = nextWidth;
      cleanup();
      const scroller = document.querySelector('#root > div');
      cleanup = optimizeReaderText(root, presentation.fontSize || 15, presentation.lineHeight || 2.05, Number(state?.scrollTop) > 0 || (scroller?.scrollTop ?? 0) > 0);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    const refresh = () => { width = 0; update(); };
    editor.on('update', refresh);
    return () => { observer.disconnect(); editor.off('update', refresh); cleanup(); };
  }, [editor, presentation.reading, presentation.fontSize, presentation.lineHeight]);
  useEffect(() => {
    if (!editor || !presentation.documentId) return;
    const onCard=(event:Event)=>{
      const {type,node}=(event as CustomEvent).detail
      if(type==='file')window.ReactNativeWebView?.postMessage(JSON.stringify({type:'shiye-file',payload:{file:node.attrs.file,label:node.attrs.label}}))
      if(type==='url')window.ReactNativeWebView?.postMessage(JSON.stringify({type:'shiye-link',payload:{href:node.attrs.url}}))
      if(type==='note')void knowledgeRequest('open',{address:{documentId:node.attrs.documentId,blockId:node.attrs.blockId}}).catch(error=>window.alert(String(error)))
    }
    const root=editor.view.dom
    root.addEventListener('yu-card-action',onCard)
    const cleanup=setKnowledgeContext(editor, { documentId: presentation.documentId, version: presentation.reading ? 'published' : 'draft',
      open: address => { void knowledgeRequest('open', { address }).catch(error => window.alert(String(error))); },
      reference: address => knowledgeRequest('reference', { address }), backlinks: () => knowledgeRequest('backlinks'),
      copy: async text => { await knowledgeRequest('copy', { text }); },
    });
    return ()=>{root.removeEventListener('yu-card-action',onCard);cleanup()}
  }, [editor, presentation.documentId, presentation.reading]);
  useEffect(() => {
    if (!editor || !presentation.reading) return;
    let active = true, timeout: ReturnType<typeof setTimeout> | undefined;
    const cleanups: (() => void)[] = [];
    void (async () => {
      const restoredState = editor.extensionManager.extensions.find(extension => extension.name === 'shiye')?.options.viewState;
      const restoring = Number(restoredState?.scrollTop) > 0;
      // At the top, offscreen images must not hold the whole article behind its placeholder.
      // Deep restoration still waits for image geometry to keep the saved position accurate.
      const images = [...document.querySelectorAll<HTMLImageElement>('.article-surface img')].filter(image => restoring || image.getBoundingClientRect().top <= window.innerHeight).map(image => {
        if (image.complete) return Promise.resolve();
        return new Promise<void>(resolve => {
          const finish = () => { image.removeEventListener('load', finish); image.removeEventListener('error', finish); resolve(); };
          image.addEventListener('load', finish, { once: true }); image.addEventListener('error', finish, { once: true });
          cleanups.push(finish);
        });
      });
      // Broken local fonts/images must not leave the reader covered forever.
      await Promise.race([Promise.all([document.fonts.ready, ...images]), new Promise(resolve => { timeout = setTimeout(resolve, 4000); })]);
      clearTimeout(timeout); cleanups.forEach(cleanup => cleanup());
      if (!active) return;
      requestAnimationFrame(() => {
        if (!active) return;
        const scroller = document.querySelector('#root > div');
        const state = editor.extensionManager.extensions.find(extension => extension.name === 'shiye')?.options.viewState;
        if (scroller) scroller.scrollTop = Math.max(0, Number(state?.scrollTop) || 0);
        requestAnimationFrame(() => {
          if (!active) return;
          paintedReaders.add(editor);
          window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-reader-ready', payload: { documentId: presentation.documentId } }));
        });
      });
    })();
    return () => { active = false; clearTimeout(timeout); cleanups.forEach(cleanup => cleanup()); };
  }, [editor, presentation.reading]);
  useEffect(() => {
    if (!editor?.isFocused || !presentation.occludedBottom) return;
    const frame = requestAnimationFrame(() => {
      const scroller = document.querySelector('#root > div');
      if (!scroller) return;
      const bottom = scroller.getBoundingClientRect().bottom - presentation.occludedBottom! - 12;
      const caret = editor.view.coordsAtPos(editor.state.selection.head);
      if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom;
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, presentation.occludedBottom]);
  useEffect(() => {
    const { documentId, sessionId, revision, reading } = presentation;
    if (!sessionId || (!reading && !presentation.editingHeader)) return;
    const scroller = document.querySelector('#root > div');
    const title = document.querySelector(reading ? '.article-heading h1' : '.edit-heading textarea');
    if (!scroller || !title) return;
    let previous: boolean | undefined;
    const update = () => {
      const hidden = title.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top;
      if (hidden !== previous) { previous = hidden; window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-title-visible', payload: { hidden, documentId, sessionId, revision } })); }
    };
    const observer = new ResizeObserver(update);
    observer.observe(title);
    observer.observe(scroller);
    scroller.addEventListener('scroll', update, { passive: true });
    update();
    return () => { observer.disconnect(); scroller.removeEventListener('scroll', update); };
  }, [presentation.editingHeader, presentation.reading, presentation.documentId, presentation.sessionId, presentation.revision]);
  return <div className={presentation.reading ? 'article-surface' : 'editor-surface'}>
    {presentation.reading && <header className="article-heading">
      <h1>{presentation.title || '无标题笔记'}</h1>
      <div className="article-meta">
        {!!presentation.updatedAt && <span>更新于 {new Date(presentation.updatedAt).toLocaleDateString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' })}</span>}
        {!!presentation.tags?.length && <div className="article-tags">{presentation.tags.map(tag => <span key={tag}>{tag}</span>)}</div>}
      </div>
    </header>}
    {!presentation.reading && presentation.editingHeader && <header className="edit-heading">
      <textarea disabled={presentation.titleDisabled} aria-label="笔记标题" placeholder="输入标题" rows={1} value={draftTitle} ref={titleInput} onChange={event => {
        const title = event.target.value.replace(/\n/g, '');
        setDraftTitle(title);
        window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-title', payload: { title } }));
      }} />
      <div className="edit-meta">
        <button className="edit-library" aria-label="移动到知识库" onClick={() => window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-move' }))}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M3 5h7l2 3h9v12H3Z" /></svg>
          <span>{presentation.libraryName}</span>
        </button>
        <button className="edit-status" onClick={() => window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'shiye-flush' }))}>
          {presentation.showWordCount ? `${presentation.words || 0} 字 · ` : ''}{presentation.statusLabel}
        </button>
      </div>
    </header>}
    <EditorContent editor={editor} />
  </div>;
}

declare global { interface Window { contentInjected?: boolean } }
const timer = setInterval(() => {
  if (!window.contentInjected) return;
  clearInterval(timer);
  createRoot(document.getElementById('root')!).render(<WebEditor />);
}, 1);

import 'katex/dist/katex.min.css'
import '@yumo/editor-core/richBlocks.css'
