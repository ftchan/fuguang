import { mindMapView } from './MindMap'
import Image from '@tiptap/extension-image'
import { NodeSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'

export const EditorImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), assetId: { default: null }, hash: { default: null } }
  },
  addNodeView() {
    return props => {
      const map = mindMapView(props)
      if (map) return map
      const { node, editor, view, getPos, HTMLAttributes } = props
      let current = node
      const doc = view.dom.ownerDocument
      const dom = doc.createElement('div'); dom.className = 'editor-image-block'; dom.contentEditable = 'false'
      const image = doc.createElement('img'); image.draggable = false
      const fallback = doc.createElement('div'); fallback.className = 'editor-image-placeholder'; fallback.setAttribute('role', 'img')
      const glyph = doc.createElement('span')
      glyph.className = 'ink-image-placeholder'
      glyph.setAttribute('aria-hidden', 'true')
      fallback.append(glyph)
      const fallbackLabel = doc.createElement('span'); fallback.append(fallbackLabel)
      let source: string | undefined
      const setImageState = (state: 'loading' | 'error' | 'ready') => {
        dom.dataset.imageState = state
        fallback.hidden = state === 'ready'
        const label = state === 'loading' ? '图片加载中…' : '图片暂时无法显示'
        fallbackLabel.textContent = label; fallback.setAttribute('aria-label', label)
      }
      const loaded = () => setImageState('ready')
      const failed = () => setImageState('error')
      image.addEventListener('load', loaded); image.addEventListener('error', failed)
      const remove = doc.createElement('button'); remove.type = 'button'; remove.className = 'editor-image-delete'; remove.textContent = '删除图片'; remove.setAttribute('aria-label', '删除图片')
      const resize = doc.createElement('button'); resize.type = 'button'; resize.className = 'editor-image-resize'; resize.setAttribute('aria-label', '拖拽调整图片尺寸')
      let cancelResize: (() => void) | undefined
      resize.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !editor.isEditable || view.composing) return
        event.preventDefault(); event.stopPropagation(); select()
        const rect = image.getBoundingClientRect(), startX = event.clientX
        if (!rect.width || !rect.height) return
        const ratio = rect.height / rect.width
        const max = dom.parentElement?.clientWidth || rect.width
        let width = rect.width
        const move = (e: PointerEvent) => {
          width = Math.min(max, Math.max(Math.min(48, max), rect.width + e.clientX - startX))
          image.style.width = `${width}px`; image.style.height = `${width * ratio}px`
        }
        const cleanup = () => {
          doc.removeEventListener('pointermove', move); doc.removeEventListener('pointerup', finish); doc.removeEventListener('pointercancel', cancel); doc.removeEventListener('keydown', escape)
          image.style.width = ''; image.style.height = ''; cancelResize = undefined
        }
        const cancel = () => { cleanup(); sync() }
        const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cancel() } }
        const finish = () => {
          cleanup()
          const pos = getPos()
          if (!editor.isEditable || typeof pos !== 'number' || view.state.doc.nodeAt(pos)?.type !== current.type) return
          if (Math.abs(width - rect.width) < 1) return
          view.dispatch(closeHistory(view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, width: Math.round(width), height: Math.round(width * ratio) })))
          view.dispatch(closeHistory(view.state.tr)); view.focus()
        }
        cancelResize = cancel
        doc.addEventListener('pointermove', move); doc.addEventListener('pointerup', finish); doc.addEventListener('pointercancel', cancel); doc.addEventListener('keydown', escape)
      })
      const select = () => {
        if (!editor.isEditable || editor.view.composing) return
        const pos = getPos()
        if (typeof pos === 'number') { editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos))); editor.view.focus() }
      }
      dom.addEventListener('mousedown', event => { if (event.button === 0 && editor.isEditable) { event.preventDefault(); select() } })
      remove.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation()
        if (!editor.isEditable || editor.view.composing) return
        const pos = getPos()
        if (typeof pos !== 'number' || editor.state.doc.nodeAt(pos)?.type !== current.type) return
        editor.view.dispatch(closeHistory(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)).deleteSelection()).scrollIntoView())
        editor.view.dispatch(closeHistory(editor.state.tr)); editor.view.focus()
      })
      const caption = doc.createElement('div')
      caption.className = 'editor-image-caption'
      const sync = () => {
        dom.dataset.align = current.attrs.pictureAlign || 'left'
        caption.textContent = current.attrs.caption || ''
        caption.hidden = !current.attrs.caption
        const nextSource = current.attrs.src || ''
        if (source !== nextSource) {
          source = nextSource
          setImageState(source ? 'loading' : 'error')
          if (source) image.src = source; else image.removeAttribute('src')
          if (source && image.complete && image.naturalWidth > 0) loaded()
        }
        image.alt = current.attrs.alt || '图片'
        if (current.attrs.title) image.title = current.attrs.title; else image.removeAttribute('title')
        dom.dataset.id = current.attrs.id || ''
        remove.hidden = resize.hidden = !editor.options.editable
        for (const name of ['width', 'height']) if (current.attrs[name]) image.setAttribute(name, String(current.attrs[name])); else image.removeAttribute(name)
      }
      // Preserve classes supplied by the extension without moving the selection frame.
      if (HTMLAttributes.class) image.className = HTMLAttributes.class
      dom.append(image, fallback, caption, remove, resize); sync()
      return {
        dom,
        update(next) { if (next.type !== current.type || next.attrs.lakeImage !== current.attrs.lakeImage) return false; current = next; sync(); return true },
        selectNode() { dom.classList.add('ProseMirror-selectednode') },
        deselectNode() { dom.classList.remove('ProseMirror-selectednode') },
        stopEvent: event => remove.contains(event.target as Node) || resize.contains(event.target as Node),
        destroy() { cancelResize?.(); image.removeEventListener('load', loaded); image.removeEventListener('error', failed) },
        ignoreMutation: () => true,
      }
    }
  },
})
