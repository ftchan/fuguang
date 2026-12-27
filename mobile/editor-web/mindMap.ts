import type { NodeViewRendererProps } from '@tiptap/core';
type Topic = { id: string; html: string; children?: Topic[] };

function plain(html: string, doc: Document) {
  const template = doc.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('script,style,iframe,object').forEach((el) => el.remove());
  template.content.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
  return template.content.textContent ?? '';
}
export function board(title: string, branches: string[]) {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const topic = (text: string) => ({ id: crypto.randomUUID(), html: escape(text), children: [] });
  const root = { ...topic(title), type: 'mindmap', children: branches.map(topic) };
  const detail = ['- ' + title, ...branches.map((x) => '  - ' + x)].join('\n');
  const value = {
    id: crypto.randomUUID(),
    diagramData: { head: { version: '2.0.0', theme: { name: 'default' } }, body: [root] },
    search: detail,
  };
  return {
    type: 'yuCard',
    attrs: { kind: 'board', label: '思维导图', detail, source: JSON.stringify({ name: 'board', value }) },
  };
}
export function mapView({ view, node }: NodeViewRendererProps) {
  if (node.attrs.kind !== 'board' || node.type.name !== 'yuCard') return;
  try {
    const map = JSON.parse(node.attrs.source),
      body = map.value.diagramData.body;
    if (map.name !== 'board' || body.length !== 1 || body[0].type !== 'mindmap') return;
    const doc = view.dom.ownerDocument,
      dom = doc.createElement('div');
    dom.className = 'mobile-map';
    dom.contentEditable = 'false';
    dom.dataset.id = node.attrs.id || '';
    let count = 0;
    function branch(t: Topic, depth: number) {
      if (depth > 40 || ++count > 1000 || typeof t.html !== 'string') throw Error('无效的主题');
      const row = doc.createElement('div'),
        name = doc.createElement('span');
      row.className = 'map-branch';
      name.textContent = plain(t.html, doc);
      row.append(name);
      if (t.children?.length) {
        const group = doc.createElement('div');
        t.children.forEach((child) => group.append(branch(child, depth + 1)));
        row.append(group);
      }
      return row;
    }
    dom.append(branch(body[0], 1));
    return { dom };
  } catch {
    return;
  }
}
