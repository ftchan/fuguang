import { parseInternalLink } from './knowledge';
import { marked, type Token } from 'marked';
import { randomUUID } from '../ports';
import { canEdit, type ContentEnvelope, type ContentNode } from './document';

export interface ExportLinks {
  attachment(node: ContentNode): string | undefined;
  document(id: string): string | undefined;
}
export interface ConversionReport { warnings: string[] }
type ResolveImage = (path: string) => Promise<string | null>;
const block = (type: string, content?: ContentNode[], attrs?: Record<string, unknown>): ContentNode => ({ type, attrs: { id: randomUUID(), ...attrs }, ...(content?.length ? { content } : {}) });
const text = (value: string): ContentNode[] => value ? [{ type: 'text', text: value }] : [];

export class MarkdownCodec {
  async decode(markdown: string, resolveImage: ResolveImage = async () => null): Promise<{ content: ContentEnvelope; report: ConversionReport }> {
    const warnings = new Set<string>();
    const inline = async (tokens: Token[] = []): Promise<ContentNode[]> => {
      const result: ContentNode[] = [];
      for (const token of tokens) {
        // Marked 18 emits checkbox tokens inside both tight and loose list
        // items. The list item's checked field already carries this state.
        if (token.type === 'checkbox') continue;
        if (token.type === 'image') {
          const id = await resolveImage(token.href);
          if (id) result.push(block('image', undefined, { assetId: id, src: `asset://${id}`, alt: token.text }));
          else { warnings.add(`未导入图片：${token.href}。已保留说明和原路径。`); result.push(...text(`![${token.text}](${token.href})`)); }
        } else if (token.type === 'strong' || token.type === 'em' || token.type === 'del' || token.type === 'link') {
          const children = await inline(token.tokens);
          const type = { strong: 'bold', em: 'italic', del: 'strike', link: 'link' }[token.type];
          const safeLink = token.type !== 'link' || /^(https?:\/\/|mailto:)/i.test(token.href);
          if (!safeLink) warnings.add('不支持的链接协议已转换为普通文本。');
          result.push(...children.map(n => n.type === 'text' && safeLink ? { ...n, marks: [...(n.marks ?? []), { type, ...(token.type === 'link' ? { attrs: { href: token.href } } : {}) }] } : n));
        } else if (token.type === 'codespan') result.push({ type: 'text', text: token.text, marks: [{ type: 'code' }] });
        else if (token.type === 'br') result.push({ type: 'hardBreak' });
        else if (token.type === 'html') { warnings.add('HTML 已以原始文本保留，未作为可执行内容导入。'); result.push(...text(token.raw)); }
        else if (token.type === 'escape' || token.type === 'text') result.push(...text(token.text));
        else result.push(...text(token.raw));
      }
      return result;
    };
    // Images are block nodes. Split mixed paragraphs without discarding surrounding inline content.
    const paragraphs = (nodes: ContentNode[], type = 'paragraph', attrs?: Record<string, unknown>) => {
      const result: ContentNode[] = []; let run: ContentNode[] = [];
      const flush = () => { if (run.length) result.push(block(type, run, attrs)); run = []; };
      for (const node of nodes) { if (node.type === 'image') { flush(); result.push(node); } else run.push(node); }
      flush(); return result.length ? result : [block(type, undefined, attrs)];
    };
    const parse = async (tokens: Token[]): Promise<ContentNode[]> => {
      const result: ContentNode[] = [];
      for (const token of tokens) {
        switch (token.type) {
          case 'space': case 'checkbox': break;
          case 'heading': result.push(...paragraphs(await inline(token.tokens), 'heading', { level: token.depth })); break;
          case 'paragraph': case 'text': result.push(...paragraphs(await inline(token.tokens ?? marked.lexer(token.text, { gfm: true }).flatMap(t => t.type === 'paragraph' ? (t.tokens ?? []) : [])))); break;
          case 'hr': result.push(block('horizontalRule')); break;
          case 'code': result.push(block('codeBlock', text(token.text), { language: token.lang || 'text' })); break;
          case 'blockquote': result.push(block('blockquote', await parse(token.tokens ?? []))); break;
          case 'list': {
            // Mixed task/non-task items become separate compatible lists.
            let group: ContentNode[] = [], taskGroup: boolean | undefined;
            const flush = () => {
              if (group.length) result.push(block(taskGroup ? 'taskList' : token.ordered ? 'orderedList' : 'bulletList', group, token.ordered ? { start: token.start || 1 } : undefined));
              group = [];
            };
            for (const item of token.items) {
              if (taskGroup !== undefined && taskGroup !== item.task) flush();
              taskGroup = item.task;
              const children = await parse(item.tokens);
              if (!children.length || children[0].type !== 'paragraph') children.unshift(block('paragraph'));
              group.push(block(item.task ? 'taskItem' : 'listItem', children, item.task ? { checked: !!item.checked } : undefined));
            }
            flush(); break;
          }
          case 'table': {
            const cells = async (row: typeof token.header, header: boolean) => block('tableRow', await Promise.all(row.map(async (cell: { tokens: Token[] }) => block(header ? 'tableHeader' : 'tableCell', paragraphs(await inline(cell.tokens))))));
            result.push(block('table', [await cells(token.header, true), ...await Promise.all(token.rows.map((row: { tokens: Token[] }[]) => cells(row, false)))])); break;
          }
          case 'html': warnings.add('HTML 已以原始文本保留。复杂表格不会作为富文本表格解析。'); result.push(block('paragraph', text(token.raw))); break;
          default: warnings.add(`暂不支持的 Markdown 结构 ${token.type} 已以原文保留。`); result.push(block('paragraph', text(token.raw)));
        }
      }
      return result;
    };
    const nodes = await parse(marked.lexer(markdown.replace(/^\uFEFF/, ''), { gfm: true }));
    return { content: { type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: nodes.length ? nodes : [block('paragraph')] } }, report: { warnings: [...warnings] } };
  }

  encode(content: ContentEnvelope, imagePath: (id: string) => string, links?: ExportLinks): { markdown: string; report: ConversionReport } {
    if (!canEdit(content)) throw new Error('无法将未知格式安全转换为 Markdown，请导出原始 JSON。');
    const warnings = new Set<string>();
    const escape = (value: string) => value.replace(/([\\`*_[\]<>])/g, '\\$1');
    const card = (node: ContentNode) => {
      const {kind,label,detail,url,documentId} = node.attrs ?? {};
      if (kind === 'math') return node.type === 'yuInline' ? '$'+label+'$' : '$$\n'+label+'\n$$';
      const title = escape(String(label || '卡片'));
      const local = links?.attachment(node) ?? (kind==='note' ? links?.document(String(documentId)) : undefined);
      if (local) return '['+title+']('+local+')';
      warnings.add(links ? '部分卡片已转为文本或外部链接。' : '卡片导出为文本或来源链接，附件原件和卡片数据请使用完整备份。');
      if (kind === 'note' && documentId) return '['+title+'](shiye://document/'+encodeURIComponent(String(documentId))+')';
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) return '['+title+']('+url.replace(/\)/g,'%29')+')';
      return title + (detail ? ' '+escape(String(detail)) : '');
    };
    const inline = (nodes: ContentNode[] = []): string => nodes.map(node => {
      if (node.type === 'hardBreak') return '  \n';
      if (node.type === 'yuInline') return card(node);
      let value = escape(node.text ?? '');
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case 'bold': value = `**${value}**`; break;
          case 'italic': value = `*${value}*`; break;
          case 'strike': value = `~~${value}~~`; break;
          case 'code': { const raw = node.text ?? ''; const fence = '`'.repeat(Math.max(1, ...[...raw.matchAll(/`+/g)].map(m => m[0].length + 1))); value = `${fence} ${raw} ${fence}`; break; }
          case 'link': {
            const href = String(mark.attrs?.href ?? '');
            const address = links && parseInternalLink(href);
            const target = address ? links?.document(address.documentId) : undefined;
            value = '['+value+']('+(target ?? href.replace(/\)/g, '%29'))+')';
            break;
          }
          default: warnings.add(`Markdown 不支持 ${mark.type} 样式，已保留文字。`);
        }
      }
      return value;
    }).join('');
    const render = (node: ContentNode): string => {
      const children = node.content ?? [];
      if (node.attrs?.textAlign === 'center' || node.attrs?.textAlign === 'right' || node.attrs?.textAlign === 'justify') warnings.add('Markdown 不保留段落对齐方式，已保留文字。');
      switch (node.type) {
        case 'yuCard': return card(node);
        case 'fold': return '**'+escape(String(node.attrs?.label || '折叠内容'))+'**\n\n'+children.map(render).join('\n\n');
        case 'columns': case 'column': case 'callout':
          warnings.add('分栏和高亮块按阅读顺序展开。');
          return children.map(render).join('\n\n');
        case 'doc': return children.map(render).join('\n\n');
        case 'paragraph': return inline(children);
        case 'heading': return `${'#'.repeat(Number(node.attrs?.level) || 1)} ${inline(children)}`;
        case 'blockquote': return children.map(render).join('\n\n').split('\n').map(l => `> ${l}`).join('\n');
        case 'horizontalRule': return '---';
        case 'codeBlock': { const raw = children.map(c => c.text ?? '').join(''); const fence = '`'.repeat(Math.max(3, ...[...raw.matchAll(/`+/g)].map(m => m[0].length + 1))); return `${fence}${String(node.attrs?.language ?? '')}\n${raw}\n${fence}`; }
        case 'image': return `![${escape(String(node.attrs?.caption || node.attrs?.alt || ''))}](${imagePath(String(node.attrs?.assetId ?? ''))})`;
        case 'bulletList': case 'orderedList': case 'taskList': return children.map((item, index) => {
          const prefix = node.type === 'orderedList' ? `${Number(node.attrs?.start ?? 1) + index}. ` : node.type === 'taskList' ? `- [${item.attrs?.checked ? 'x' : ' '}] ` : '- ';
          return item.content?.map(render).join('\n\n').split('\n').map((line, i) => i ? `${' '.repeat(prefix.length)}${line}` : `${prefix}${line}`).join('\n') ?? prefix;
        }).join('\n');
        case 'table': {
          warnings.add('表格已导出为 GFM：段落换行与单元格内复杂结构将简化。');
          const rows = children.map(row => (row.content ?? []).map(cell => (cell.content ?? []).map(render).join(' ').replace(/\n/g, ' ').replace(/\|/g, '\\|')));
          if (!rows.length) return '';
          return [rows[0], rows[0].map(() => '---'), ...rows.slice(1)].map(row => `| ${row.join(' | ')} |`).join('\n');
        }
        case 'documentLink': case 'documentEmbed': {
          const path = links?.document(String(node.attrs?.documentId));
          if (path) return '['+escape(String(node.attrs?.alias || '引用文档'))+']('+path+')';
          warnings.add('部分引用指向导出范围外的笔记，已保留文档 ID。'); return `[${escape(String(node.attrs?.alias || '引用文档'))}](shiye://document/${node.attrs?.documentId}${node.attrs?.blockId ? `#${node.attrs.blockId}` : ''})`;
        }
        default: throw new Error(`无法安全导出内容块 ${node.type}`);
      }
    };
    return { markdown: `${render(content.payload)}\n`, report: { warnings: [...warnings] } };
  }
}
