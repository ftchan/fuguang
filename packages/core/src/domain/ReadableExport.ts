import { marked, Renderer } from 'marked';
import { MarkdownCodec, type ExportLinks } from './MarkdownCodec';
import { canEdit, type Document } from './document';
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
export function readableHtml(documents: Document[], images: Record<string, string>, links?: ExportLinks & { allowed: Set<string> }) {
  const renderer = new Renderer(), warnings: string[] = [];
  renderer.html = ({ text }) => escapeHtml(text);
  renderer.link = ({ href, text }) => links?.allowed.has(href) || /^(https?:\/\/|mailto:)/i.test(href) ? `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>` : escapeHtml(text);
  renderer.image = ({ href, text }) => links?.allowed.has(href) || /^data:image\/(jpeg|png|webp|gif);base64,/i.test(href) ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}" />` : `<span>[图片不可用：${escapeHtml(text)}]</span>`;
  const body = documents.map(document => {
    let content: string;
    if (canEdit(document.content)) {
      const result = new MarkdownCodec().encode(document.content, id => images[id] ?? `missing-asset-${id}`, links);
      warnings.push(...result.report.warnings.map(w => `${document.title}：${w}`));
      content = marked.parse(result.markdown, { renderer, async: false });
    } else {
      warnings.push(`${document.title}：格式不支持排版，已保留原始 JSON。`);
      content = `<pre>${escapeHtml(JSON.stringify(document.content, null, 2))}</pre>`;
    }
    return `<article><h1>${escapeHtml(document.title || '无标题笔记')}</h1>${content}</article>`;
  }).join('');
  return { html: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${links ? " 'self' file:" : ""}; style-src 'unsafe-inline'"><title>浮光笔记导出</title><style>body{font:15px/1.8 system-ui,sans-serif;color:#252923;margin:32px}article{max-width:800px;margin:auto;overflow-wrap:anywhere}article+article{break-before:page;margin-top:48px}img{max-width:100%;height:auto}pre{white-space:pre-wrap;background:#f3f2ee;padding:16px;border-radius:10px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:8px}blockquote{border-left:3px solid #ad785f;padding-left:16px;color:#68645d}a{color:#687a64}@page{margin:24px}</style></head><body>${body}${warnings.length ? `<aside><h2>转换报告</h2><pre>${escapeHtml(warnings.join('\n'))}</pre></aside>` : ''}</body></html>`, warnings };
}
