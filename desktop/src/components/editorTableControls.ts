import { Extension } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { cellAround, CellSelection } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { tableContext, tableInfo, selectTableRange } from '@yumo/editor-core/tableEditing.ts'
import { locateBlock } from '@yumo/editor-core/blockCommands.ts'
import type { EditorCommand } from '@yumo/editor-core/types.ts'
import { executeEditorCommand } from './editorCommands'
import { showToast } from '../services/notifications'

/** Table selection grips and a context menu, shared by desktop note editors. */
export const EditorTableControls = Extension.create({
  name: 'desktopTableControls',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [new Plugin({
      props: {
        decorations(state) {
          const marks: Decoration[] = []
          state.doc.descendants((node, pos, parent, index) => {
            // Keep the real table exit for keyboard editing without displaying
            // an extra blank line before the following non-paragraph block.
            if (node.type.name !== 'paragraph' || node.content.size || !parent || index === 0 || index + 1 === parent.childCount
              || parent.child(index - 1).type.name !== 'table' || parent.child(index + 1).type.name === 'paragraph') return
            const active = state.selection.$head.parent === node
            marks.push(Decoration.node(pos, pos + node.nodeSize, { class: `editor-table-exit${active ? ' editor-table-exit-active' : ''}` }))
          })
          return DecorationSet.create(state.doc, marks)
        },
      },
      view(view) {
        const doc = view.dom.ownerDocument, win = doc.defaultView!
        const root = doc.createElement('div'); root.className = 'editor-table-controls'
        const grips = doc.createElement('div'); grips.setAttribute('role', 'toolbar'); grips.setAttribute('aria-label', '表格行列选择')
        const menu = doc.createElement('div'); menu.className = 'editor-table-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', '表格操作'); menu.hidden = true
        root.append(grips, menu); doc.body.append(root)
        const listeners: (() => void)[] = []
        const listen = (target: EventTarget, type: string, listener: EventListener, capture = false) => { target.addEventListener(type, listener, capture); listeners.push(() => target.removeEventListener(type, listener, capture)) }
        let targetId = '', frame = 0, rowAnchor = 0, colAnchor = 0, anchorTable = ''
        const blocked = () => !editor.isEditable || view.composing || !!view.dom.closest('[inert]')
        const close = (focus = false) => { menu.hidden = true; if (focus) view.focus() }
        const target = () => locateBlock(view.state, targetId)
        const tableDOM = () => {
          const found = target(), node = found && view.nodeDOM(found.pos)
          return node instanceof win.HTMLElement ? node.matches('table') ? node as HTMLTableElement : node.querySelector('table') : null
        }
        const setTarget = (table: HTMLTableElement) => {
          const id = table.getAttribute('data-id') || ''
          if (!locateBlock(view.state, id)) return false
          if (targetId !== id) { targetId = id; close() }
          return true
        }
        const select = (axis: 'row' | 'column', index: number, extend = false) => {
          const found = target()
          if (blocked() || !found) return false
          if (anchorTable !== targetId) { rowAnchor = colAnchor = 0; anchorTable = targetId; extend = false }
          if (!extend) { if (axis === 'row') rowAnchor = index; else colAnchor = index }
          const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(found.pos + 1)))
          if (!selectTableRange(tr, axis, extend ? axis === 'row' ? rowAnchor : colAnchor : index, index)) return false
          view.dispatch(tr); view.focus(); return true
        }
        const currentInfo = () => {
          const context = tableContext(view.state.tr, false, false)
          return context?.node.attrs.id === targetId ? tableInfo(editor) : undefined
        }
        const perform = (action: EditorCommand) => {
          if (blocked()) return
          if (action === 'clearCells' && !(view.state.selection instanceof CellSelection)) {
            const { $from } = view.state.selection
            for (let depth = $from.depth; depth > 0; depth--) if (['tableCell', 'tableHeader'].includes($from.node(depth).type.name)) {
              view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, $from.before(depth)))); break
            }
          }
          try { executeEditorCommand(editor, { documentId: view.dom.dataset.documentId || '', sessionId: 'desktop', revision: 0, action }, new Map()); close(true) }
          catch (error) {
            showToast(error instanceof Error ? error.message : String(error))
          }
        }
        const open = (x: number, y: number) => {
          const info = currentInfo()
          if (blocked() || !info) return
          menu.replaceChildren()
          const title = doc.createElement('div'); title.className = 'editor-table-menu-title'
          title.textContent = info.selection === 'row' ? `已选择第 ${info.rowStart + 1}${info.rowEnd > info.rowStart ? `–${info.rowEnd + 1}` : ''} 行`
            : info.selection === 'column' ? `已选择第 ${info.colStart + 1}${info.colEnd > info.colStart ? `–${info.colEnd + 1}` : ''} 列` : '表格操作'
          menu.append(title)
          const add = (label: string, run: () => void, disabled = false, danger = false) => {
            const button = doc.createElement('button'); button.type = 'button'; button.textContent = label; button.setAttribute('role', 'menuitem'); button.disabled = disabled
            if (danger) button.className = 'danger'
            button.onmousedown = event => event.preventDefault(); button.onclick = run; menu.append(button)
          }
          add('选中当前行', () => { if (select('row', info.rowStart)) open(x, y) })
          add('选中当前列', () => { if (select('column', info.colStart)) open(x, y) })
          const separator = () => { const line = doc.createElement('div'); line.className = 'editor-table-separator'; line.setAttribute('role', 'separator'); menu.append(line) }
          separator()
          const actions: [string, EditorCommand, boolean?][] = [
            ['上方插入行', 'addRowBefore'], ['下方插入行', 'addRow'], ['左侧插入列', 'addColumnBefore'], ['右侧插入列', 'addColumn'],
            ['合并单元格', 'mergeCells', !info.canMerge], ['拆分单元格', 'splitCell', !info.canSplit], ['清空所选内容', 'clearCells'],
            ['切换表头', 'header'],
          ]
          actions.forEach(([label, action, disabled]) => add(label, () => perform(action), disabled))
          separator()
          for (const [label, action] of [['删除所选行', 'deleteRow'], ['删除所选列', 'deleteColumn'], ['删除表格', 'deleteTable']] as const) add(label, () => perform(action), false, true)
          menu.hidden = false; menu.style.maxHeight = `${win.innerHeight - 16}px`
          menu.style.left = `${Math.max(8, Math.min(x, win.innerWidth - menu.offsetWidth - 8))}px`
          menu.style.top = `${Math.max(8, Math.min(y, win.innerHeight - menu.offsetHeight - 8))}px`
          menu.style.transformOrigin = `${x - menu.offsetLeft}px ${y - menu.offsetTop}px`
          menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
        }
        const draw = () => {
          frame = 0; grips.replaceChildren(); grips.hidden = true
          if (blocked()) { close(); return }
          const context = tableContext(view.state.tr, false, false)
          if (menu.hidden && view.hasFocus() && context) targetId = context.node.attrs.id || ''
          const table = tableDOM()
          if (!table || !view.dom.contains(table)) { close(); return }
          if (!view.hasFocus() && !root.contains(doc.activeElement) && !table.matches(':hover')) return
          const rect = table.getBoundingClientRect(), info = currentInfo()
          if (rect.bottom < 0 || rect.top > win.innerHeight) return
          grips.hidden = false
          const grip = (axis: 'row' | 'column', index: number, x: number, y: number) => {
            if (x < 0 || x > win.innerWidth || y < 0 || y > win.innerHeight) return
            const button = doc.createElement('button'); button.type = 'button'; button.className = `editor-table-grip ${axis}`
            button.setAttribute('aria-label', `选择第 ${index + 1} ${axis === 'row' ? '行' : '列'}（按住 Shift 可多选）`)
            button.title = `选择第 ${index + 1} ${axis === 'row' ? '行' : '列'}；右键打开操作菜单`
            const selected = axis === 'row' ? info?.selection === 'row' && index >= info.rowStart && index <= info.rowEnd : info?.selection === 'column' && index >= info.colStart && index <= info.colEnd
            button.setAttribute('aria-pressed', String(!!selected))
            button.style.left = `${x}px`; button.style.top = `${y}px`
            button.onmousedown = event => event.preventDefault()
            button.onclick = event => select(axis, index, event.shiftKey)
            button.oncontextmenu = event => { event.preventDefault(); if (!selected) select(axis, index); open(event.clientX, event.clientY) }
            grips.append(button)
          }
          Array.from(table.rows).forEach((row, index) => { const r = row.getBoundingClientRect(); grip('row', index, rect.left - 4, r.top + r.height / 2 - 6) })
          let column = 0
          if (table.rows[0]) for (const cell of Array.from(table.rows[0].cells)) {
            const r = cell.getBoundingClientRect()
            for (let span = 0; span < cell.colSpan; span++) grip('column', column++, r.left + r.width * (span + .5) / cell.colSpan - 6, rect.top - 4)
          }
        }
        const schedule = () => { if (!frame) frame = win.requestAnimationFrame(draw) }
        listen(view.dom, 'pointermove', raw => {
          if (blocked() || !menu.hidden) return
          const table = (raw.target as Element).closest('table')
          if (table && view.dom.contains(table) && setTarget(table)) schedule()
        })
        listen(view.dom, 'contextmenu', raw => {
          const event = raw as MouseEvent
          const cell = (event.target as Element).closest('td,th'), table = cell?.closest('table')
          if (blocked() || !cell || !table || !view.dom.contains(table) || !setTarget(table)) return
          const targetCell = cellAround(view.state.doc.resolve(view.posAtDOM(cell, 0)))
          if (!targetCell) return
          const selection = view.state.selection
          let included = selection instanceof TextSelection &&
            cellAround(selection.$from)?.pos === targetCell.pos && cellAround(selection.$to)?.pos === targetCell.pos
          if (selection instanceof CellSelection) selection.forEachCell((_node, pos) => { if (pos === targetCell.pos) included = true })
          if (!included) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(targetCell.pos + 1))))
          event.preventDefault(); open(event.clientX, event.clientY)
        })
        listen(doc, 'pointerdown', event => { if (!menu.contains(event.target as Node)) close() }, true)
        listen(doc, 'keydown', raw => {
          const event = raw as KeyboardEvent
          if (view.hasFocus() && event.shiftKey && event.key === 'F10') {
            const context = tableContext(view.state.tr, false, false)
            if (!context) return
            targetId = context.node.attrs.id; const rect = tableDOM()?.getBoundingClientRect()
            if (rect) { event.preventDefault(); open(rect.left + 20, rect.top + 20) }
            return
          }
          if (menu.hidden || !menu.contains(doc.activeElement)) return
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) }
          else if (event.key === 'Tab') close()
          else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
            event.preventDefault()
            const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')), index = buttons.indexOf(doc.activeElement as HTMLButtonElement)
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
            buttons[next]?.focus()
          }
        }, true)
        listen(doc, 'scroll', event => { if (!menu.contains(event.target as Node)) { close(); schedule() } }, true); listen(win, 'resize', () => { close(); schedule() })
        listen(view.dom, 'blur', schedule); listen(view.dom, 'focus', schedule)
        schedule()
        return {
          update: (_view, previous) => { if (previous.doc !== view.state.doc) close(); schedule() },
          destroy: () => { listeners.forEach(off => off()); win.cancelAnimationFrame(frame); root.remove() },
        }
      },
    })]
  },
})
