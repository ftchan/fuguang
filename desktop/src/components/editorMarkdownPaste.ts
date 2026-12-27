import { marked, Renderer, type Token } from 'marked'
import { DOMParser, type Schema, type Slice } from '@tiptap/pm/model'

// Parse only recognizable Markdown; ordinary prose keeps the plain-paste path.
function hasMarkdown(tokens: Token[]): boolean {
  return tokens.some(token => {
    if (['heading', 'code', 'blockquote', 'list', 'table', 'hr', 'strong', 'em', 'del', 'codespan', 'link', 'image'].includes(token.type)) return true
    if (token.type === 'html') return /<img\s/i.test(token.raw)
    return 'tokens' in token && Array.isArray(token.tokens) && hasMarkdown(token.tokens)
  })
}

export function markdownPasteSlice(text: string, schema: Schema, ownerDocument: Document): Slice | null {
  const tokens = marked.lexer(text.replace(/^\uFEFF/, ''), { gfm: true })
  if (!hasMarkdown(tokens)) return null
  // Template contents are inert. Only supported content tags and a small set of
  // attributes reach the schema parser, never scripts, handlers or source IDs.
  const template = ownerDocument.createElement('template')
  const renderer = new Renderer()
  const renderCode = renderer.code.bind(renderer)
  renderer.code = token => renderCode(token).replace(/\n<\/code><\/pre>/, '</code></pre>')
  template.innerHTML = marked.parser(tokens, { async: false, gfm: true, renderer })
  template.content.querySelectorAll('script,style,iframe,object,embed,svg,math,form').forEach(node => node.remove())
  const allowed = new Set('p br h1 h2 h3 h4 h5 h6 strong b em i s del code pre blockquote ul ol li table thead tbody tr th td hr img a input'.split(' '))
  for (const element of Array.from(template.content.querySelectorAll('*'))) {
    if (!allowed.has(element.localName)) { element.replaceWith(...element.childNodes); continue }
    const attrs = Object.fromEntries(Array.from(element.attributes).map(attr => [attr.name, attr.value]))
    for (const attr of Array.from(element.attributes)) element.removeAttribute(attr.name)
    if (element.localName === 'img') {
      if (!/^https?:\/\//i.test(attrs.src ?? '')) { element.remove(); continue }
      for (const key of ['src', 'alt', 'title']) if (attrs[key]) element.setAttribute(key, attrs[key])
      for (const key of ['width', 'height']) if (/^\d+(\.\d+)?$/.test(attrs[key] ?? '')) element.setAttribute(key, attrs[key])
    }
    if (element.localName === 'a' && /^(https?:\/\/|mailto:)/i.test(attrs.href ?? '')) element.setAttribute('href', attrs.href)
    if (element.localName === 'code' && /^language-[\w+-]+$/.test(attrs.class ?? '')) element.className = attrs.class
    if (element.localName === 'ol' && /^\d+$/.test(attrs.start ?? '')) element.setAttribute('start', attrs.start)
    if (element.localName === 'input') {
      const item = element.closest('li')
      if (attrs.type === 'checkbox' && item) {
        item.setAttribute('data-type', 'taskItem')
        item.setAttribute('data-checked', String('checked' in attrs))
        item.parentElement?.setAttribute('data-type', 'taskList')
      }
      element.remove()
    }
  }
  const container = ownerDocument.createElement('div')
  container.append(template.content)
  return DOMParser.fromSchema(schema).parseSlice(container)
}
