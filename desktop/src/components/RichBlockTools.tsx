import { Dropdown, Header, Popover } from "@heroui/react"
import type { IconName } from "../services/ink"
import { insertCard } from "./cardInsertion"
import { FormulaPreview } from "./FormulaPreview"
import { MindMapDialog } from "./MindMap"
import { mapAttributes, newMindMap, readMindMap, type MindMap, type Topic } from "../services/mindMap"
import { openUrl } from "@tauri-apps/plugin-opener"
import { useEffect, useRef, useState } from "react"
import type { Editor } from "@tiptap/react"
import type { Node } from "@tiptap/pm/model"
import { TextSelection } from "@tiptap/pm/state"
import { closeHistory } from "@tiptap/pm/history"
import { save } from "@tauri-apps/plugin-dialog"
import { invoke } from "@tauri-apps/api/core"
import { SlashMenu, type SlashItem } from "./SlashMenu"
import { Action, Icon, toolGroups } from "./Design"
import { ModalPresence, PresenceModal } from "./ModalPresence"
import { openInternal } from "../services/knowledge"
import { pickAttachment, attachmentBytes } from "../services/attachments"
import { requireStableStorage } from "../services/storageMigration"

type Target = { node: Node; pos: number }
const names = {
  math: "行内公式",
  formula: "独立公式",
  date: "日期",
  status: "状态",
  media: "媒体链接",
  fold: "折叠标题",
  caption: "图片说明",
}
type Form = keyof typeof names
const tones = { blue: "蓝", green: "绿", yellow: "黄", red: "红", purple: "紫" }
function AttachmentView({ node, close }: { node: Node; close: () => void }) {
  const { label, file } = node.attrs
  const [progress, report] = useState("正在读取附件…"),
    [retry, again] = useState(0)
  const [ready, setReady] = useState(false),
    [url, preview] = useState("")
  const [saving, setSaving] = useState(false)
  const name =
    String(label)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .replace(/^\.+/, "") || "附件"
  const ext = name.split(".").pop()!.toLowerCase()
  const mime = new Map(
    Object.entries({
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      mp4: "video/mp4",
      webm: "video/webm",
      mp3: "audio/mpeg",
      wav: "audio/wav",
      m4a: "audio/mp4",
    }),
  ).get(ext)
  useEffect(() => {
    let active = true,
      src = ""
    const controller = new AbortController()
    attachmentBytes(
      file,
      (msg) => {
        if (active) report(msg)
      },
      !!mime,
      controller.signal,
    )
      .then((bytes) => {
        if (!active) return
        if (mime) {
          src = URL.createObjectURL(new Blob([bytes], { type: mime }))
          preview(src)
        }
        report("已校验，可离线使用 · " + file.size.toLocaleString() + " 字节")
        setReady(true)
      })
      .catch((e) => {
        if (active) report("读取失败，" + String(e))
      })
    return () => {
      active = false
      controller.abort()
      if (src) URL.revokeObjectURL(src)
    }
  }, [retry, file, mime])
  async function saveAs() {
    setSaving(true)
    try {
      const path = await save({ defaultPath: name })
      if (path) {
        requireStableStorage()
        await invoke("save_attachment", { path, hash: file.hash, size: file.size, parts: file.parts })
        report("已保存")
      }
    } catch (e) {
      report("保存失败，" + String(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <PresenceModal
      title={name}
      onCancel={close}
      confirmLoading={saving}
      footer={
        ready ? (
          <Action onClick={() => void saveAs()} disabled={saving}>
            另存为
          </Action>
        ) : progress.startsWith("读取失败") ? (
          <Action
            onClick={() => {
              report("正在重试…")
              again(retry + 1)
            }}
          >
            重试
          </Action>
        ) : (
          <></>
        )
      }
    >
      <div className="yu-attachment">
        {url &&
          (mime?.startsWith("image") ? (
            <img src={url} alt={name} />
          ) : mime?.startsWith("audio") ? (
            <audio controls src={url} />
          ) : (
            <video controls src={url} />
          ))}
        <p role="status">{progress}</p>
      </div>
    </PresenceModal>
  )
}

export function RichBlockTools({
  editor,
  notify,
  applyTool,
  editing,
}: {
  editor: Editor
  notify: (s: string) => void
  editing: boolean
  applyTool?: (icon: string) => void
}) {
  const [panel, show] = useState<Form | "mindmap" | "file" | URL | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [map, setMap] = useState<MindMap>()
  const statusAnchor = useRef<HTMLElement | null>(null)
  const pendingLink = useRef<URL | null>(null)
  const [text, setText] = useState(""),
    [tone, setTone] = useState("blue"),
    [target, select] = useState<Target>()
  const close = () => {
    pendingLink.current = null
    show(null)
  }
  function confirmLink(url: URL) {
    // A closing dialog can still be mounted during its exit animation.
    if (pendingLink.current !== url) return
    close()
    void openUrl(url.href).catch(() => notify("无法打开网页，请检查系统默认浏览器"))
  }
  function form(key: Form, value = "", item?: Target) {
    select(item)
    setText(value)
    setTone(item?.node.attrs.tone || "blue")
    show(key)
  }
  useEffect(() => {
    const root = editor.view.dom
    const listener = (event: Event) => {
      const { type, node, pos } = (event as CustomEvent<Target & { type: string }>).detail
      if (editor.state.doc.nodeAt(pos) !== node) return
      if (type === "mindmap") {
        const data = readMindMap(node.attrs.lakeImage ?? node.attrs.source)
        if (!data) return
        setMap(data)
        select({ node, pos })
        show("mindmap")
      }
      if (type === "url" && /^https?:\/\//i.test(node.attrs.url)) {
        if (node.attrs.kind === "bookmark") {
          try {
            const url = new URL(node.attrs.url)
            if (url.username || url.password) return notify("无法打开包含登录信息的链接")
            pendingLink.current = url
            show(url)
          } catch {
            notify("网页链接无效")
          }
        } else {
          void openUrl(node.attrs.url).catch((e) => notify(String(e)))
        }
      }
      if (type === "note") openInternal({ documentId: node.attrs.documentId, blockId: node.attrs.blockId })
      if (type === "edit" && editing && editor.isEditable) {
        if (node.attrs.kind === "status") {
          const anchor = editor.view.nodeDOM(pos)
          if (!(anchor instanceof HTMLElement)) return
          statusAnchor.current = anchor
        }
        form(node.attrs.kind === "math" && node.type.name === "yuCard" ? "formula" : node.attrs.kind, node.attrs.label, { node, pos })
      }
      if (type === "file") {
        select({ node, pos })
        show("file")
      }
    }
    root.addEventListener("yu-card-action", listener)
    return () => root.removeEventListener("yu-card-action", listener)
  }, [editor, editing, notify])
  const chain = () => editor.chain().focus(null, { scrollIntoView: false })
  function run(command: () => boolean) {
    if (editor.isDestroyed || !editor.isEditable || editor.view.composing) return
    try {
      editor.view.dispatch(closeHistory(editor.state.tr))
      if (!command()) throw Error("当前位置无法使用此格式")
      editor.view.dispatch(closeHistory(editor.state.tr))
      close()
    } catch (e) {
      notify(String(e))
    }
  }
  const active = (name: string) => editor.isActive(name)
  const list = active("taskItem") ? "taskItem" : "listItem"
  const paragraph = active("heading") ? "heading" : "paragraph"
  const attrs = (type: string, changes: object) => chain().updateAttributes(type, changes).run()
  function unwrap(type: "columns" | "fold") {
    return chain()
      .command(({ tr }) => {
        const { $from } = tr.selection
        for (let depth = $from.depth; depth > 0; depth--) {
          const block = $from.node(depth)
          if (block.type.name !== type) continue
          const children: Node[] = []
          if (type === "columns") block.forEach((column) => column.forEach((child) => children.push(child)))
          else block.forEach((child) => children.push(child))
          tr.replaceWith($from.before(depth), $from.after(depth), children)
          return true
        }
        return false
      })
      .run()
  }
  function addCard(attrs: Record<string, unknown>) {
    return chain().command(({ tr }) => !!insertCard(tr, attrs)).run()
  }
  async function attach() {
    close()
    try {
      const attrs = await pickAttachment()
      if (attrs) run(() => addCard(attrs))
    } catch (e) {
      notify(String(e))
    }
  }
  function applyMap(root: Topic) {
    if (!map || !editing) return
    if (target && root === map.value.diagramData.body[0]) return close()
    const attributes = mapAttributes(map, root)
    run(() => {
      if (!target) return addCard(attributes)
      if (editor.state.doc.nodeAt(target.pos) !== target.node) throw Error("内容已变化，请重新选择")
      return chain().command(({ tr, state }) => {
        // A legacy image preview becomes a board only on explicit confirmation.
        tr.setNodeMarkup(target.pos, state.schema.nodes.yuCard, { ...attributes, id: target.node.attrs.id })
        return true
      }).run()
    })
  }
  function apply(color = tone) {
    const label = text.trim()
    if (panel === "caption") return run(() => attrs("image", { caption: label }))
    if (!label) return notify("请输入内容")
    if (panel === "fold")
      return run(() =>
        active("fold") ? attrs("fold", { label }) : chain().wrapIn("fold", { label, expanded: true }).run(),
      )
    const kind = panel === "formula" ? "math" : panel
    const data = { kind, label, tone: color, url: "" }
    if (kind === "media") {
      try {
        const url = new URL(label)
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw Error()
        data.url = url.href
        data.label = url.hostname
      } catch {
        return notify("请输入有效的网页链接")
      }
    }
    run(() => {
      if (!target) {
        if (panel === "formula" || panel === "media") return addCard(data)
        return chain().insertContent({ type: "yuInline", attrs: data }).run()
      }
      if (editor.state.doc.nodeAt(target.pos) !== target.node) throw Error("内容已变化，请重新选择")
      return chain()
        .command(({ tr }) => {
          tr.setNodeMarkup(target.pos, undefined, { ...target.node.attrs, ...data, source: "" })
          return true
        })
        .run()
    })
  }
  function menuSections(slash = false) {
    const item = (label: string, icon: IconName, action: () => void, color?: string): SlashItem =>
      ({ label, icon, action, color })
    const option = (label: string, icon: IconName, command: () => boolean, color?: string) =>
      item(label, icon, () => run(command), color)
    const input = (key: Exclude<Form, "status">, value = "") =>
      item(names[key], key, () => form(key, value))
    const group = (title: string, items: (SlashItem | false)[]) => ({
      title, items: items.filter((entry): entry is SlashItem => !!entry),
    })
    const toolbar = applyTool ? toolGroups.flatMap(section => section.tools)
      .map(({ label, icon }) => item(label, icon, () => applyTool(icon))) : []
    const inserts = slash ? [] : toolbar.filter(({icon}) => ["image", "code", "table", "divider"].includes(icon))
    const insertSection = inserts.length ? [group("插入", inserts)] : []
    if (active("codeBlock")) {
      const code = editor.getAttributes("codeBlock")
      return [group("代码显示", ([
        ["lineNumbers", "行号", "numbers"], ["wrapCode", "自动换行", "wrapCode"],
        ["foldCode", "折叠", code.foldCode ? "unfold" : "fold"],
      ] as const).map(([key, label, icon]) =>
        option((code[key] ? "关闭" : "开启") + label, icon, () => attrs("codeBlock", { [key]: !code[key] })),
      )), ...insertSection]
    }
    if (active("image")) return [group("图片", [
      option("左对齐", "alignLeft", () => attrs("image", { pictureAlign: "left" })),
      option("居中", "alignCenter", () => attrs("image", { pictureAlign: "center" })),
      option("右对齐", "alignRight", () => attrs("image", { pictureAlign: "right" })),
      input("caption", editor.getAttributes("image").caption),
    ]), ...insertSection]
    const isMark = ({ icon }: SlashItem) => ["bold", "italic", "strike"].includes(icon)
    return [
      ...(slash ? [
        group("常用格式", [
          option("正文", "textColor", () => chain().setParagraph().run()),
          ...toolbar.filter(entry => !isMark(entry)),
        ]),
      ] : []),
      ...(active("table") ? [group("单元格", [
        ...([["顶部", "top", "alignTop"], ["垂直居中", "middle", "alignMiddle"], ["底部", "bottom", "alignBottom"]] as const)
          .map(([label, value, icon]) => option(label, icon, () => chain().setCellAttribute("vertical", value).run())),
        ...(["浅蓝", "浅黄", "浅绿", "无底色"]).map((label, i) =>
          option(label, i === 3 ? "clearFormat" : "cellColor", () =>
            chain().setCellAttribute("cellColor", ["#def0ff", "#fff4ce", "#d6f5e5", null][i]).run(),
            ["#4389d8", "#cb9626", "#43a67a"][i])),
      ])] : []),
      group("插入", [
        ...inserts,
        item("思维导图", "mindMap", () => {
          select(undefined)
          setMap(newMindMap())
          show("mindmap")
        }),
        input("math"), input("formula"), input("date", new Date().toLocaleDateString("sv-SE")),
        option("状态", "tag", () => chain().insertContent({
          type: "yuInline", attrs: { kind: "status", label: "状态", tone: "blue" },
        }).run()),
        item("附件", "attachment", () => void attach()),
        input("media"), input("fold", editor.getAttributes("fold").label || "折叠内容"),
        active("fold") && option("取消折叠块", "unfold", () => unwrap("fold")),
      ]),
      group("分栏", active("column") ? [
        ...[1, 2, 3].map(weight => option("栏宽 ×" + weight, "columnWidth", () => attrs("column", { weight }))),
        option("取消分栏", "removeColumns", () => unwrap("columns")),
      ] : ([2, 3, 4] as const).map(n =>
        option(n + " 栏", `columns${n}`, () => chain().insertContent({
          type: "columns",
          content: Array.from({ length: n }, () => ({ type: "column", content: [{ type: "paragraph" }] })),
        }).command(({ tr }) => {
          // Tiptap initially puts the selection in the last column.
          const { $from } = tr.selection
          for (let depth = $from.depth; depth > 0; depth--) {
            if ($from.node(depth).type.name !== "columns") continue
            tr.setSelection(TextSelection.near(tr.doc.resolve($from.start(depth))))
            break
          }
          return true
        }).run()),
      )),
      group("文字", [
        ...(slash ? toolbar.filter(isMark) : []),
        ...([["underline", "下划线", "underline"], ["sup", "上标", "sup"], ["sub", "下标", "sub"], ["code", "行内代码", "inlineCode"]] as const)
          .map(([mark, label, icon]) => option(label, icon, () => chain().toggleMark(mark).run())),
        option("渐变", "gradient", () => chain().toggleMark("gradient", { colors: "#3478d4|#963dd4" }).run()),
        option("清除格式", "clearFormat", () => chain().unsetAllMarks().run()),
      ]),
      group("段落", [
        ...([3, 4, 5, 6] as const).map(level =>
          option("H" + level, `h${level}`, () => chain().toggleHeading({ level }).run())),
        option("两端对齐", "justify", () => chain().setTextAlign("justify").run()),
        ...(active(list) ? [
          option("增加缩进", "indent", () => chain().sinkListItem(list).run()),
          option("减少缩进", "outdent", () => chain().liftListItem(list).run()),
        ] : [option("首行缩进", "indent", () =>
          attrs(paragraph, { firstIndent: editor.getAttributes(paragraph).firstIndent ? null : 2 }))]),
        ...[1, 1.5, 2, 2.5, null].map(n =>
          option((n || "默认") + " 行距", "lineHeight", () => attrs(paragraph, { lineSpacing: n }))),
      ]),
      group("高亮块", [
        ...Object.entries(tones).map(([tone, label], i) =>
          option(label, "callout", () => active("callout")
            ? attrs("callout", { tone })
            : chain().wrapIn("callout", { tone }).run(),
          ["#3384dd", "#1ca36a", "#e54747", "#8a65e4", "#cb9626"][i])),
        active("callout") && option("取消高亮块", "clearFormat", () => chain().lift("callout").run()),
      ]),
    ]
  }
  return (
    <>
      {editing && (
        <div className="tool-group">
          {applyTool && <SlashMenu editor={editor} sections={() => menuSections(true)} />}
          <Dropdown isOpen={menuOpen} onOpenChange={setMenuOpen}>
            <Action className="tool-button" label="更多格式与插入" title="更多格式与插入">
              <span className="editor-insert-icon"><Icon name="plus" size={18} /></span>
            </Action>
            {menuOpen && (
              <Dropdown.Popover placement="bottom start" className="editor-insert-menu">
                <Dropdown.Menu aria-label="更多格式与插入">
                  {menuSections().map(({ title, items }) => (
                    <Dropdown.Section key={title}>
                      <Header className="insert-menu-title">{title}</Header>
                      {items.map(({ label, action, icon, color }) => (
                        <Dropdown.Item key={label} id={label} textValue={label} onAction={() => {
                          setMenuOpen(false)
                          action()
                        }}>
                          <span className="insert-item-icon" style={{ color }}><Icon name={icon} size={16}/></span>
                          {label}
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Section>
                  ))}
                </Dropdown.Menu>
              </Dropdown.Popover>
            )}
          </Dropdown>
        </div>
      )}
      {editing && panel === "status" && target && (
        <Popover.Content isOpen triggerRef={statusAnchor} placement="bottom start" className="popover status-popover"
          onOpenChange={open => { if (!open) close() }}>
          <Popover.Dialog className="popover__dialog" aria-label="编辑状态">
            <form onSubmit={event => { event.preventDefault(); apply() }}>
              <input aria-label="状态名称" value={text} autoFocus onFocus={event => event.target.select()}
                onChange={event => setText(event.target.value)} placeholder="输入状态名称"/>
              <button type="submit" disabled={!text.trim()}>确定</button>
            </form>
            <div role="group" aria-label="状态颜色">
              {Object.entries(tones).map(([key, label]) => (
                <button type="button" key={key} aria-label={label + "色"} title={label + "色"} data-tone={key}
                  aria-pressed={key === tone} onClick={() => apply(key)} />
              ))}
            </div>
          </Popover.Dialog>
        </Popover.Content>
      )}
      <ModalPresence>
        {panel === "mindmap" && map ? (
          <MindMapDialog map={map} editing={editing && editor.isEditable} close={close} save={applyMap} notify={notify}/>
        ) : panel instanceof URL ? (
          <PresenceModal title="打开外部网页？" okText="打开网页" onCancel={close} onOk={() => confirmLink(panel)}>
            <div className="bookmark-confirm">
              <p>将在默认浏览器中访问 <strong dir="ltr">{panel.host}</strong></p>
              <div dir="ltr">{panel.href}</div>
            </div>
          </PresenceModal>
        ) : panel === "file" && target ? (
          <AttachmentView node={target.node} close={close} />
        ) : editing && panel && panel !== "status" && panel in names ? (
          <PresenceModal title={names[panel as Form]} onCancel={close} onOk={() => apply()} className={panel === "formula" ? "formula-dialog" : ""}>
            {panel === "formula" && <label htmlFor="formula-source">LaTeX 代码</label>}
            <textarea
              className="yu-card-field"
              id={panel === "formula" ? "formula-source" : undefined}
              spellCheck={panel === "formula" ? false : undefined}
              aria-label={names[panel as Form]}
              autoFocus
              value={text}
              placeholder={
                panel === "media" ? "https://" : panel === "math" || panel === "formula" ? "LaTeX 公式" : ""
              }
              onChange={(e) => setText(e.target.value)}
            />
            {panel === "formula" && <FormulaPreview source={text}/>}
          </PresenceModal>
        ) : null}
      </ModalPresence>
    </>
  )
}
