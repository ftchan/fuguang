import type { Editor } from '@tiptap/core'

const contentSelector = '.tiptap,.memo-stream-rich'
const fieldSelector = 'input,textarea,[contenteditable="true"],.mind-stage [contenteditable="plaintext-only"]'

/** Keep native text selection within document content and form fields. */
export function installContentSelection(doc: Document) {
  const element = (target: EventTarget | Node | null) => target && 'nodeType' in target
    ? target.nodeType === 1 ? target as Element : (target as Node).parentElement : null
  const allowed = (target: EventTarget | Node | null) => element(target)?.closest(`${contentSelector},${fieldSelector}`)
  const onSelect = (event: Event) => { if (!allowed(event.target)) event.preventDefault() }
  const onDrag = (event: Event) => { if (!allowed(event.target) && !element(event.target)?.closest('[draggable="true"]')) event.preventDefault() }
  const onKey = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'a') return
    const target = element(event.target)
    if (target?.closest(fieldSelector)) return
    const selection = doc.getSelection()
    const content = target?.closest(contentSelector) ?? (target === doc.body || target === doc.documentElement ? element(selection?.focusNode ?? null)?.closest(contentSelector) : null)
    event.preventDefault()
    event.stopPropagation()
    if (content && !content.closest('[inert]')) {
      const editor = (content as HTMLElement & { editor?: Editor }).editor
      if (editor && !editor.isDestroyed) { editor.commands.selectAll(); editor.view.focus() }
      else selection?.selectAllChildren(content)
    } else selection?.removeAllRanges()
  }
  doc.addEventListener('selectstart', onSelect)
  doc.addEventListener('dragstart', onDrag, true)
  doc.addEventListener('keydown', onKey, true)
  return () => {
    doc.removeEventListener('selectstart', onSelect)
    doc.removeEventListener('dragstart', onDrag, true)
    doc.removeEventListener('keydown', onKey, true)
  }
}
