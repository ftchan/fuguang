import { Extension, Node as TiptapNode, mergeAttributes, type Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { collectBlocks, internalLink, parseInternalLink, type InternalAddress } from '@yumo/core/domain/knowledge.ts';
import type { ContentNode } from '@yumo/core/domain/document.ts';
import { blockAtPosition, locateBlock } from './blockCommands';
export interface KnowledgeContext {
  documentId: string;
  version?: 'draft' | 'published';
  open(address: InternalAddress): void;
  reference(address: InternalAddress): Promise<{ title: string; node?: ContentNode; message?: string }>;
  backlinks(): Promise<{ documentId: string; blockId: string | null; title: string }[]>;
  copy(text: string): Promise<void>;
}
const contexts = new WeakMap<Editor, KnowledgeContext>();
export function setKnowledgeContext(editor: Editor, context: KnowledgeContext) {
  contexts.set(editor, { ...context, open: address => {
    if (address.documentId === context.documentId && (address.version || 'published') === (context.version || 'published')) {
      if (address.blockId) { if (!jumpToBlock(editor, address.blockId)) editor.view.dom.ownerDocument.defaultView?.alert('目标块不存在于当前版本中'); }
      else editor.view.dom.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    context.open(address);
  } });
  editor.view.dom.dataset.documentId = context.documentId;
  editor.view.dom.dispatchEvent(new CustomEvent('yumo-knowledge-context'));
  document.dispatchEvent(new CustomEvent('yumo-reference-context', { detail: editor }));
  return () => { contexts.delete(editor); delete editor.view.dom.dataset.documentId; };
}
export function jumpToBlock(editor: Editor, id: string) {
  const block = locateBlock(editor.state, id);
  if (!block) return false;
  const element = editor.view.nodeDOM(block.pos);
  if (!(element instanceof HTMLElement)) return false;
  const reduced = editor.view.dom.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  if (!reduced) element.animate([{ backgroundColor: 'rgba(22,119,255,.16)' }, { backgroundColor: 'transparent' }], { duration: 1800 });
  return true;
}
// Safe read-only renderer. References inside embeds remain links: no recursive
// fetch, cyclic expansion, active editor, HTML injection or draft fallback.
function renderPublished(node: ContentNode, doc: Document, open: KnowledgeContext['open']): globalThis.Node {
  if (node.type === 'text') {
    let rendered: globalThis.Node = doc.createTextNode(node.text ?? '');
    const tags: Record<string,string> = { bold:'strong',italic:'em',strike:'s',code:'code',underline:'u',highlight:'mark' };
    for (const mark of node.marks ?? []) if (tags[mark.type]) { const wrapper = doc.createElement(tags[mark.type]); wrapper.append(rendered); rendered = wrapper; }
    return rendered;
  }
  if (node.type === 'documentLink' || node.type === 'documentEmbed') {
    const button = doc.createElement('button'); button.type = 'button'; button.textContent = String(node.attrs?.alias || '引用文档');
    button.onclick = () => open({ documentId: String(node.attrs?.documentId), blockId: typeof node.attrs?.blockId === 'string' ? node.attrs.blockId : undefined }); return button;
  }
  const tags: Record<string,string> = { paragraph:'p', heading:`h${Math.min(6,Math.max(1,Number(node.attrs?.level)||1))}`, bulletList:'ul', orderedList:'ol', listItem:'li', taskList:'ul', taskItem:'li', table:'table', tableRow:'tr', tableCell:'td', tableHeader:'th', blockquote:'blockquote', codeBlock:'pre', horizontalRule:'hr', hardBreak:'br' };
  const element = doc.createElement(tags[node.type] || (node.type==='yuInline' ? 'span' : 'div'));
  if (['yuInline','yuCard','fold'].includes(node.type)) element.textContent = [node.attrs?.label,node.attrs?.detail].filter(Boolean).join(' ');
  if (['tableCell','tableHeader'].includes(node.type)) for (const attr of ['colspan','rowspan']) { const value = Number(node.attrs?.[attr]); if (Number.isInteger(value) && value > 0 && value < 1000) element.setAttribute(attr,String(value)); }
  if (node.type === 'taskItem') element.append(doc.createTextNode(node.attrs?.checked ? '☑ ' : '☐ '));
  if (node.type === 'image') {
    const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
    if (/^(data:image\/|asset:\/\/|https?:\/\/asset\.localhost\/)/.test(src)) { const image = doc.createElement('img'); image.src = src; image.alt = String(node.attrs?.alt || '引用图片'); image.style.maxWidth = '100%'; element.append(image); }
    else element.textContent = `[图片附件尚未同步：${String(node.attrs?.alt || '图片')}]`;
  }
  node.content?.forEach(child => element.append(renderPublished(child, doc, open)));
  return element;
}
export function DocumentReference(name: 'documentLink' | 'documentEmbed') {
  return TiptapNode.create({
    name, group: 'block', atom: true,
    addAttributes: () => ({ documentId: { default: null }, blockId: { default: null }, alias: { default: '' } }),
    parseHTML: () => [{ tag: `div[data-type="${name}"]` }],
    renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': name }), String(HTMLAttributes.alias || '引用文档')],
    addNodeView() { return ({ node, editor }) => {
      const dom = document.createElement('div'); dom.className = 'yumo-reference'; dom.contentEditable = 'false';
      let current = node, generation = 0, disposed = false;
      const refresh = async () => {
        const context = contexts.get(editor), run = ++generation;
        dom.dataset.id = current.attrs.id || ''; dom.replaceChildren();
        const button = document.createElement('button'); button.type = 'button'; button.textContent = current.attrs.alias || '引用文档'; dom.append(button);
        const address = { documentId: String(current.attrs.documentId), blockId: current.attrs.blockId || undefined };
        button.onclick = () => context?.open(address);
        if (!context) return;
        try {
          const value = await context.reference(address);
          if (disposed || run !== generation) return;
          button.textContent = value.title;
          if (value.message) { const status = document.createElement('small'); status.textContent = value.message; dom.append(status); }
          else if (name === 'documentEmbed' && value.node) dom.append(renderPublished(value.node, document, context.open));
        } catch { if (!disposed && run === generation) { const status = document.createElement('small'); status.textContent = '引用读取失败，重新打开可重试'; dom.append(status); } }
      };
      const contextListener = (event: Event) => { if ((event as CustomEvent).detail === editor) void refresh(); };
      document.addEventListener('yumo-reference-context', contextListener); void refresh();
      return { dom, update(next) { if (next.type !== current.type) return false; current = next; void refresh(); return true; }, destroy() { disposed = true; document.removeEventListener('yumo-reference-context', contextListener); }, stopEvent: () => true };
    }; },
  });
}
export const KnowledgeTools = Extension.create({
  name: 'knowledgeTools',
  addOptions() { return { outlineOpen: false, collapsedOutline: false }; },
  addProseMirrorPlugins() {
    const editor = this.editor;
    const outlineOpen = this.options.outlineOpen;
    const collapsedOutline = this.options.collapsedOutline;
    return [new Plugin({ props: { handlePaste(_view, event) {
      if (!editor.isEditable || editor.view.composing) return false;
      const address = parseInternalLink(event.clipboardData?.getData('text/plain') || '');
      if (!address) return false;
      return editor.commands.insertContent({ type: 'documentLink', attrs: { documentId: address.documentId, blockId: address.blockId || null } });
    } }, view(view) {
      const doc = view.dom.ownerDocument;
      const panel = doc.createElement('details'); panel.className = 'yumo-knowledge';
      panel.open = outlineOpen;
      const summary = doc.createElement('summary'); summary.textContent = '大纲'; panel.append(summary);
      let compact: HTMLSpanElement | undefined;
      if (collapsedOutline) {
        panel.classList.add('yumo-knowledge-compact');
        const label = doc.createElement('span'); label.className = 'yumo-knowledge-label'; label.textContent = '大纲';
        compact = doc.createElement('span'); compact.className = 'yumo-outline-compact'; compact.setAttribute('aria-hidden', 'true');
        summary.replaceChildren(label, compact);
        // Closing leaves the pointer/focus on the same control. Require it to
        // leave before showing a preview, including keyboard collapse.
        summary.onclick = () => { if (panel.open) summary.dataset.previewBlocked = 'true'; };
        summary.onpointerleave = () => { delete summary.dataset.previewBlocked; };
        summary.onblur = () => { delete summary.dataset.previewBlocked; };
        summary.onkeydown = event => {
          if (event.key === 'Escape') summary.dataset.previewBlocked = 'true';
        };
      }
      const body = doc.createElement('div'); body.className = 'yumo-knowledge-body'; panel.append(body);
      view.dom.before(panel);
      let timer: ReturnType<typeof setTimeout>, disposed = false, generation = 0, editable = editor.isEditable;
      const status = doc.createElement('p'); status.setAttribute('role','status');
      const button = (label: string, fn: () => void) => { const el = doc.createElement('button'); el.type = 'button'; el.textContent = label; el.onclick = fn; return el; };
      const copy = async (blockId?: string) => {
        const context = contexts.get(editor); if (!context) { status.textContent = '请先保存文档'; return; }
        try { await context.copy(internalLink({ documentId: context.documentId, blockId, version: context.version })); status.textContent = '已复制应用内链接'; view.dom.dispatchEvent(new CustomEvent('yumo-block-copy-result', { detail: status.textContent })); }
        catch { status.textContent = '复制失败，请重试'; view.dom.dispatchEvent(new CustomEvent('yumo-block-copy-result', { detail: status.textContent })); }
      };
      const render = async () => {
        if (disposed) return;
        const run = ++generation, context = contexts.get(editor);
        panel.hidden = !context; if (!context) return;
        body.replaceChildren();
        const close = button("关闭大纲", () => { panel.open = false; }); close.className = "yumo-knowledge-close"; body.append(close);
        const outline = doc.createElement('nav'); outline.setAttribute('aria-label','文档大纲');
        const headings = collectBlocks(editor.getJSON() as ContentNode).filter(item => item.type === 'heading');
        if (compact) {
          summary.setAttribute('aria-label', panel.open ? '收起大纲' : '展开大纲');
          const lines = doc.createElement('span'); lines.className = 'yumo-outline-lines';
          const preview = doc.createElement('span'); preview.className = 'yumo-outline-preview';
          const title = doc.createElement('span'); title.className = 'yumo-outline-preview-title'; title.textContent = '大纲'; preview.append(title);
          for (const heading of headings) {
            const line = doc.createElement('span'); line.className = 'yumo-outline-line'; line.dataset.level = String(heading.level); lines.append(line);
            const row = doc.createElement('span'); row.className = 'yumo-outline-preview-row'; row.dataset.level = String(heading.level); row.textContent = heading.text || '无标题';
            row.style.paddingLeft = `${(heading.level - 1) * 12}px`; preview.append(row);
          }
          if (!headings.length) {
            const line = doc.createElement('span'); line.className = 'yumo-outline-line'; lines.append(line);
            const empty = doc.createElement('span'); empty.className = 'yumo-outline-preview-row'; empty.textContent = '暂无标题'; preview.append(empty);
          }
          compact.replaceChildren(lines, preview);
        }
        for (const heading of headings) {
          const item = button(heading.text || '无标题', () => { jumpToBlock(editor, heading.blockId); if (window.innerWidth < 700) panel.open = false; });
          item.dataset.level = String(heading.level);
          item.title = heading.text || '无标题';
          item.style.paddingLeft = `calc(var(--outline-padding, 8px) + ${heading.level-1} * var(--outline-indent, 14px))`;
          outline.append(item);
        }
        if (!headings.length) { outline.classList.add('is-empty'); outline.textContent = '暂无标题'; }
        body.append(outline);
      };
      const refresh = () => { clearTimeout(timer); timer = setTimeout(() => { if (panel.open || collapsedOutline) void render(); }, 250); };
      const copyBlock = (event: Event) => { void copy((event as CustomEvent<string>).detail); };
      panel.ontoggle = () => {
        if (collapsedOutline && !panel.open) summary.dataset.previewBlocked = 'true';
        if (panel.open || collapsedOutline) void render();
      };
      const contextChanged = () => { panel.hidden = !contexts.has(editor); if (panel.open || collapsedOutline) void render(); };
      view.dom.addEventListener('yumo-knowledge-context', contextChanged); view.dom.addEventListener('yumo-copy-block', copyBlock);
      const click = (event: Event) => {
        const a = (event.target as Element).closest?.('a[href]'), address = a && parseInternalLink(a.getAttribute('href') || '');
        if (address) { event.preventDefault(); event.stopPropagation(); contexts.get(editor)?.open(address); }
      };
      view.dom.addEventListener('click', click, true); contextChanged();
      return { update: (_view, previous) => { if (editable !== editor.isEditable || !previous.doc.eq(view.state.doc)) refresh(); editable = editor.isEditable; }, destroy: () => { disposed = true; clearTimeout(timer); panel.remove(); view.dom.removeEventListener('yumo-knowledge-context',contextChanged); view.dom.removeEventListener('yumo-copy-block',copyBlock); view.dom.removeEventListener('click',click,true); } };
    } })];
  },
});
