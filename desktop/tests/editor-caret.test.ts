import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TextSelection } from '@tiptap/pm/state'
import { JSDOM } from 'jsdom'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorCaret, isAfterSoftBreak } from '../src/components/editorCaret'

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'getComputedStyle']) {
  Object.defineProperty(globalThis, key, { configurable: true, value: (dom.window as any)[key] })
}
Object.defineProperty(dom.window.navigator, 'userAgent', { configurable: true, value: 'AppleWebKit/605.1.15 Safari/605.1.15' })
Object.defineProperty(document, 'hasFocus', { value: () => true })
Object.assign(globalThis, { ResizeObserver: class { observe() {} disconnect() {} } })
let pending: FrameRequestCallback | undefined
let frameId = 0
dom.window.requestAnimationFrame = callback => { pending = callback; return ++frameId }
dom.window.cancelAnimationFrame = () => { pending = undefined }
function paint() { const callback = pending; pending = undefined; callback?.(0) }
function fixture(content: string) {
  const host = document.createElement('div')
  document.body.append(host)
  const editor = new Editor({ element: host, extensions: [StarterKit, EditorCaret], content, editorProps: { handleScrollToSelection: () => true } })
  editor.view.hasFocus = () => true
  editor.view.coordsAtPos = () => ({ left: 10, right: 10, top: 20, bottom: 50 })
  const caret = document.querySelector<HTMLElement>('.editor-soft-break-caret')!
  caret.getBoundingClientRect = () => ({ height: 20 } as DOMRect)
  return { editor, host, caret, destroy() { editor.destroy(); host.remove() } }
}

test('soft-break detection covers later text, consecutive breaks, nested blocks and code without leaking to another paragraph', () => {
  const f = fixture('<p>first<br>second<br>third</p><ul><li><p>one<br>two</p></li></ul><pre><code>one\ntwo</code></pre><p>last</p>')
  try {
    f.editor.state.doc.descendants((node, pos) => {
      if (!node.isText) return
      const value = node.text!
      const expected = ['second', 'third', 'two'].includes(value)
      if (value === 'one\ntwo') {
        assert.equal(isAfterSoftBreak(f.editor.state.doc.resolve(pos + 3)), false)
        assert.equal(isAfterSoftBreak(f.editor.state.doc.resolve(pos + 4)), true)
      } else {
        assert.equal(isAfterSoftBreak(f.editor.state.doc.resolve(pos)), expected, value)
        assert.equal(isAfterSoftBreak(f.editor.state.doc.resolve(pos + node.nodeSize)), expected, value)
      }
    })
  } finally { f.destroy() }
})

test('caret paint follows selection, hands composition and ranges back to native, and cleans up without changing content', () => {
  const f = fixture('<p>one<br>two</p>')
  try {
    const before = f.editor.getJSON()
    f.editor.commands.setTextSelection(5)
    paint()
    assert.equal(f.caret.hidden, false)
    assert.equal(f.caret.style.top, '25px')
    assert.equal(f.editor.view.dom.classList.contains('editor-soft-break-caret-visible'), true)
    assert.deepEqual(f.editor.getJSON(), before)
    f.editor.view.dom.dispatchEvent(new dom.window.Event('compositionstart'))
    assert.equal(f.caret.hidden, true)
    assert.equal(f.editor.view.dom.classList.contains('editor-soft-break-caret-visible'), false)
    f.editor.view.dom.dispatchEvent(new dom.window.Event('compositionend'))
    paint()
    assert.equal(f.caret.hidden, false)
    f.editor.commands.setTextSelection({ from: 5, to: 7 })
    paint()
    assert.equal(f.caret.hidden, true)
    f.editor.commands.setTextSelection(8)
    paint()
    assert.equal(f.caret.hidden, false)
    f.editor.setEditable(false)
    paint()
    assert.equal(f.caret.hidden, true)
    f.editor.setEditable(true)
    f.editor.commands.setTextSelection(2)
    paint()
    assert.equal(f.caret.hidden, true)
    assert.deepEqual(f.editor.getJSON(), before)
  } finally { f.destroy() }
  assert.equal(document.querySelector('.editor-soft-break-caret'), null)
  assert.equal(pending, undefined)
})

test('an empty line after a hard break uses the visual line start rather than the previous text run', () => {
  const f = fixture('<p>one<br></p>')
  try {
    const before = f.editor.getJSON()
    const line = f.editor.view.dom.querySelector<HTMLElement>('br.ProseMirror-trailingBreak')!
    line.getBoundingClientRect = () => ({ left: 3, right: 3, top: 52, bottom: 80, height: 28 } as DOMRect)
    f.editor.commands.setTextSelection(5)
    paint()
    assert.equal(f.caret.style.left, '3px')
    assert.equal(f.caret.style.top, '56px')
    assert.deepEqual(f.editor.getJSON(), before)
  } finally { f.destroy() }
})

test('nested WebKit preedit shortening repairs only a spurious jump to paragraph start', () => {
  const f = fixture('<blockquote><p>白pin纸</p></blockquote>')
  try {
    const {editor} = f
    const start = 2
    editor.commands.setTextSelection(start + 4)
    const shorten = (position: number, composition: boolean) => {
      const end = editor.state.selection.head
      const tr = editor.state.tr.delete(end - 1, end)
      tr.setSelection(TextSelection.create(tr.doc, position))
      if (composition) tr.setMeta('composition', 1)
      editor.view.dispatch(tr)
    }
    shorten(start, true)
    assert.equal(editor.state.selection.head, start + 3)
    assert.equal(editor.state.doc.textContent, '白pi纸')
    shorten(start + 1, true)
    assert.equal(editor.state.selection.head, start + 1)
    editor.commands.setTextSelection(start + 2)
    shorten(start, false)
    assert.equal(editor.state.selection.head, start)
    assert.equal(editor.state.doc.textContent, '白纸')
    assert.equal(editor.commands.undo(), true)
    assert.equal(editor.state.doc.textContent, '白pin纸')
  } finally { f.destroy() }
})

test('Chromium keeps the native caret', () => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' })
  const editor = new Editor({ element: document.createElement('div'), extensions: [StarterKit, EditorCaret], content: '<p>one<br>two</p>' })
  try { assert.equal(document.querySelector('.editor-soft-break-caret'), null) } finally { editor.destroy() }
})
