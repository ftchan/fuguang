import { Dropdown, Popover } from "@heroui/react"
import type { Editor } from "@tiptap/react"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Action, Icon, toolGroups, type EditorTool } from "./Design"
import { RichBlockTools } from "./RichBlockTools"
import { TextFormatTools } from "./TextFormatTools"
import { keepToolbarSelection } from "./editorCommands"
import { applyParagraphStyle, applyTextFormat } from "./textFormat"

export const alignments = [
  ["left", "左对齐", "alignLeft"],
  ["center", "居中对齐", "alignCenter"],
  ["right", "右对齐", "alignRight"],
] as const

export function alignmentActive(editor: Editor, value: string) {
  return editor.isActive({ textAlign: value }) || (value === "left" &&
    (editor.isActive("paragraph", { textAlign: null }) || editor.isActive("heading", { textAlign: null })))
}

const fullWidth = 625
const levels = [0, 1, 2, 3, 4, 5, 6] as const
const headingLabel = (level: number) => level ? `标题 ${level}` : "正文"
const buttons = toolGroups.flatMap(group => group.tools)

export function NoteToolbar({ editor, defaultSize, notify, insert, renderTool }: {
  editor: Editor
  defaultSize: number
  notify(message: string): void
  insert(icon: string): void
  renderTool(tool: EditorTool): ReactNode
}) {
  // Measure the centered slot after reserving the action width on both sides.
  const bar = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [open, setOpen] = useState(false)
  const overflow = width < fullWidth
  useLayoutEffect(() => {
    if (!overflow) setOpen(false)
    if (!open) return
    const close = () => setOpen(false)
    editor.on("focus", close)
    return () => { editor.off("focus", close) }
  }, [editor, open, overflow])
  useLayoutEffect(() => {
    const node = bar.current!
    const measure = () => setWidth(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const level = editor.getAttributes("heading").level ?? 0
  const alignment = alignments.find(([value]) => alignmentActive(editor, value)) ?? alignments[0]
  function format(command: () => void) {
    try {
      command()
      setOpen(false)
    } catch (error) { notify(error instanceof Error ? error.message : String(error)) }
  }
  const heading = <Dropdown>
    <Action className="tool-button note-heading-trigger" label={`段落样式：${headingLabel(level)}`} disabled={editor.isActive("codeBlock")}>
      <span className="note-menu-value">{headingLabel(level)}<span className="format-chevron"/></span>
    </Action>
    <Dropdown.Popover placement="bottom start" className="note-choice-popover">
      <Dropdown.Menu aria-label="段落样式" selectionMode="single" selectedKeys={[String(level)]}>
        {levels.map(n => <Dropdown.Item key={n} id={String(n)} textValue={headingLabel(n)}
          onAction={() => format(() => applyParagraphStyle(editor, n))}>
          {headingLabel(n)}<Dropdown.ItemIndicator />
        </Dropdown.Item>)}
      </Dropdown.Menu>
    </Dropdown.Popover>
  </Dropdown>
  const align = <Dropdown>
    <Action className="tool-button note-align-trigger" label={`段落对齐：${alignment[1]}`} title={alignment[1]} disabled={editor.isActive("codeBlock")}>
      <span className="note-menu-value"><Icon name={alignment[2]} size={18}/><span className="format-chevron"/></span>
    </Action>
    <Dropdown.Popover placement="bottom start" className="note-choice-popover">
      <Dropdown.Menu aria-label="段落对齐" selectionMode="single" selectedKeys={[alignment[0]]}>
        {alignments.map(([value, label, icon]) => <Dropdown.Item key={value} id={value} textValue={label}
          onAction={() => format(() => applyTextFormat(editor, "textAlign", value))}>
          <Icon name={icon} size={16}/>{label}<Dropdown.ItemIndicator />
        </Dropdown.Item>)}
      </Dropdown.Menu>
    </Dropdown.Popover>
  </Dropdown>
  // Minimum widths include the group separators and the overflow trigger.
  const tools = (...icons: string[]) => buttons.filter(tool => icons.includes(tool.icon)).map(renderTool)
  const alignWidth = 560
  const groups = [
    [175, "paragraph", true, heading],
    [445, "color", false, <TextFormatTools editor={editor} defaultSize={defaultSize} notify={notify}/>],
    [225, "marks", true, tools("bold")],
    [515, "emphasis", false, tools("italic", "strike")],
    [alignWidth, "align", true, align],
    [310, "lists", width < alignWidth, tools("bullets", "numbers")],
    [fullWidth, "tasks", false, tools("todo")],
    [fullWidth, "references", true, tools("quote", "link")],
  ] as const
  function controls(inPopover: boolean) {
    return groups.map(([minimum, key, divider, children]) =>
      (width < minimum) === inPopover && <div key={key} className="note-tool-set" data-divider={divider || undefined}>{children}</div>
    )
  }
  return <div className="editor-toolbar note-tools" role="toolbar" aria-label="编辑工具" onMouseDownCapture={keepToolbarSelection}>
    <div ref={bar} className="note-tool-slot">
      <div className="note-tool-row">
        <RichBlockTools editing applyTool={insert} editor={editor} notify={notify}/>
        {controls(false)}
        {overflow && <Popover isOpen={open} onOpenChange={setOpen}>
          <Action className="tool-button note-format-trigger" label="更多格式" title="更多格式"><span className="note-menu-value">Aa<span className="format-chevron"/></span></Action>
          <Popover.Content placement="bottom start" className="note-format-popover">
            <Popover.Dialog aria-label="更多格式">
              <div className="editor-toolbar note-tools note-overflow" onMouseDownCapture={keepToolbarSelection}>
                {controls(true)}
              </div>
            </Popover.Dialog>
          </Popover.Content>
        </Popover>}
      </div>
    </div>
  </div>
}
