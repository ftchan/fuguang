import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { IconName } from "../services/ink"
import { Icon } from "./Design"
import { matchesSlash, slashQuery } from "./slashCommands"

export type SlashItem = { label: string; icon: IconName; action: () => void; color?: string }
type Section = { title: string; items: SlashItem[] }

export function SlashMenu({ editor, sections }: { editor: Editor; sections: () => Section[] }) {
  const [match, setMatch] = useState<ReturnType<typeof slashQuery>>()
  const [index, setIndex] = useState(0)
  const menu = useRef<HTMLDivElement>(null)
  const start = useRef<number | undefined>(undefined)
  function dismiss() {
    start.current = undefined
    setMatch(undefined)
  }

  useLayoutEffect(() => {
    const root = editor.view.dom
    // Only start on typed text. Moving through an existing slash or undoing
    // a command must never reopen the menu.
    let typed = false
    function beforeInput(event: InputEvent) {
      typed = (event.inputType === "insertText" || event.inputType === "insertCompositionText") &&
        (event.data === "/" || event.data === "／")
    }
    const update = ({ transaction }: { transaction: Editor["state"]["tr"] }) => {
      if (!transaction.docChanged && !transaction.selectionSet) return
      const trigger = typed && transaction.docChanged
      typed = false
      if (!trigger && start.current === undefined) return
      if (!editor.isEditable || !editor.isFocused || !transaction.docChanged) return dismiss()
      const next = slashQuery(editor.state, trigger ? undefined : start.current)
      if (!next) return dismiss()
      start.current = next.from
      setIndex(0)
      setMatch(next)
    }
    root.addEventListener("beforeinput", beforeInput)
    root.addEventListener("mousedown", dismiss)
    editor.on("transaction", update).on("blur", dismiss)
    return () => {
      root.removeEventListener("beforeinput", beforeInput)
      root.removeEventListener("mousedown", dismiss)
      editor.off("transaction", update).off("blur", dismiss)
    }
  }, [editor])

  const groups = match ? sections().map(({ title, items }) => ({
    title, items: items.filter(item => matchesSlash(match.query, title, item.label, item.icon)),
  })).filter(group => group.items.length) : []
  const items = groups.flatMap(group => group.items)
  function choose(item: SlashItem) {
    if (!match || editor.isDestroyed || !editor.isEditable || editor.view.composing) return
    const current = slashQuery(editor.state, match.from)
    if (start.current !== match.from || current?.query !== match.query || current.to !== match.to) return dismiss()
    dismiss()
    editor.view.dispatch(closeHistory(editor.state.tr).delete(match.from, match.to))
    item.action()
  }

  useLayoutEffect(() => {
    if (!match) return
    const root = editor.view.dom
    function keydown(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229 || editor.view.composing) {
        // Let the IME confirm text without also splitting the paragraph.
        if (event.key === "Enter") event.stopPropagation()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (event.key === "Escape") dismiss()
      else if (!items.length) return
      else if (event.key === "Enter") choose(items[index])
      else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        setIndex((index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length)
      } else return
      event.preventDefault()
      event.stopPropagation()
    }
    root.addEventListener("keydown", keydown, true)
    return () => root.removeEventListener("keydown", keydown, true)
  })

  useLayoutEffect(() => {
    const box = menu.current
    if (!box || !match) return
    const position = () => {
      if (editor.isDestroyed || match.from > editor.state.doc.content.size) return
      const caret = editor.view.coordsAtPos(match.from)
      const above = caret.top - 18, below = window.innerHeight - caret.bottom - 18
      const flip = below < Math.min(360, box.scrollHeight + 2) && above > below
      box.style.maxHeight = Math.min(360, flip ? above : below) + "px"
      box.style.left = Math.max(12, Math.min(caret.left, window.innerWidth - box.offsetWidth - 12)) + "px"
      box.style.top = (flip ? caret.top - box.offsetHeight - 6 : caret.bottom + 6) + "px"
      box.style.transformOrigin = flip ? "bottom left" : "top left"
    }
    position()
    window.addEventListener("resize", position)
    window.addEventListener("scroll", position, true)
    return () => {
      window.removeEventListener("resize", position)
      window.removeEventListener("scroll", position, true)
    }
  }, [editor, match])
  useLayoutEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [match, index])

  if (!match || !items.length) return null
  return createPortal(
    <div ref={menu} className="editor-slash-menu editor-insert-menu" role="listbox" aria-label="快捷插入"
      onMouseDown={event => event.preventDefault()}>
      {groups.map(({ title, items: entries }) => (
        <div className="menu-section" key={title} role="group" aria-label={title}>
          <div className="insert-menu-title">{title}</div>
          {entries.map(item => (
            <button key={item.label} type="button" tabIndex={-1} role="option" aria-selected={item === items[index]}
              onMouseMove={() => setIndex(items.indexOf(item))} onClick={() => choose(item)}>
              <span className="insert-item-icon" style={{ color: item.color }}><Icon name={item.icon} size={16}/></span>
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </div>, document.body)
}
