import { Extension, Mark, Node, mergeAttributes } from "@tiptap/core"
import { renderFormula } from "./formula"

// Only the importer can supply opaque payloads. Pasted HTML cannot claim local assets.
const imports = new WeakMap<Element, Record<string, any>>()
export const importAttrs = (el: Element) => imports.get(el)
export function importedElement(el: Element, attrs: Record<string, any>) {
  imports.set(el, attrs)
  return el
}
const hidden = (value: unknown = null) => ({ default: value, rendered: false, parseHTML: () => null })
const color = (value: string) => /^(#[\da-f]{3,8}|rgba?\([\d.,% ]+\))$/i.test(value)
const styles = Extension.create({
  name: "paragraphLayout",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          lineSpacing: {
            default: null,
            parseHTML: (el) => Number(el.style.lineHeight) || null,
            renderHTML: (a) =>
              a.lineSpacing >= 1 && a.lineSpacing <= 5
                ? { style: "line-height:" + Number(a.lineSpacing) }
                : {},
          },
          firstIndent: {
            default: null,
            parseHTML: (el) =>
              /^\d+(\.\d+)?em$/.test(el.style.textIndent) ? parseFloat(el.style.textIndent) : null,
            renderHTML: (a) =>
              a.firstIndent > 0 && a.firstIndent <= 10
                ? { style: "text-indent:" + Number(a.firstIndent) + "em" }
                : {},
          },
        },
      },
      {
        types: ["tableHeader", "tableCell"],
        attributes: {
          cellColor: {
            default: null,
            parseHTML: (el) => el.style.backgroundColor || null,
            renderHTML: (a) => (color(a.cellColor) ? { style: "background-color:" + a.cellColor } : {}),
          },
          vertical: {
            default: null,
            parseHTML: (el) => el.style.verticalAlign || null,
            renderHTML: (a) =>
              ["top", "middle", "bottom"].includes(a.vertical)
                ? { style: "vertical-align:" + a.vertical }
                : {},
          },
        },
      },
      {
        types: ["tableRow"],
        attributes: {
          rowHeight: {
            default: null,
            parseHTML: (el) => parseFloat(el.style.height) || null,
            renderHTML: (a) =>
              a.rowHeight > 0 && a.rowHeight <= 2000
                ? { style: "height:" + Number(a.rowHeight) + "px" }
                : {},
          },
        },
      },
      {
        types: ["image"],
        attributes: {
          pictureAlign: {
            default: null,
            parseHTML: (el) => imports.get(el)?.pictureAlign || el.dataset.align || null,
            renderHTML: (a) => (a.pictureAlign ? { "data-align": a.pictureAlign } : {}),
          },
          caption: { ...hidden(""), parseHTML: (el) => imports.get(el)?.caption },
          lakeImage: { ...hidden(), parseHTML: (el) => imports.get(el)?.lakeImage },
        },
      },
      {
        types: ["codeBlock"],
        attributes: {
          lineNumbers: { ...hidden(false), parseHTML: (el) => imports.get(el)?.lineNumbers },
          wrapCode: { ...hidden(false), parseHTML: (el) => imports.get(el)?.wrapCode },
          foldCode: { ...hidden(false), parseHTML: (el) => imports.get(el)?.foldCode },
          lakeCode: { ...hidden(), parseHTML: (el) => imports.get(el)?.lakeCode },
        },
      },
      {
        types: ["table"],
        attributes: { lakeTable: { ...hidden(), parseHTML: (el) => imports.get(el)?.lakeTable } },
      },
    ]
  },
})
const scripts = ["sup", "sub"].map((tag) =>
  Mark.create({
    name: tag,
    excludes: tag === "sup" ? "sub" : "sup",
    parseHTML: () => [{ tag }],
    renderHTML: () => [tag, 0],
  }),
)
const gradient = Mark.create({
  name: "gradient",
  addAttributes: () => ({ colors: hidden() }),
  parseHTML: () => [
    { tag: "span[data-yu-gradient]", getAttrs: (el) => ({ colors: el.getAttribute("data-yu-gradient") }) },
  ],
  renderHTML({ mark }) {
    const colors = String(mark.attrs.colors).split("|")
    return colors.length === 2 && colors.every(color)
      ? [
          "span",
          {
            "data-yu-gradient": colors.join("|"),
            style:
              "background-image:linear-gradient(90deg," +
              colors.join(",") +
              ");background-clip:text;-webkit-background-clip:text;color:transparent",
          },
          0,
        ]
      : ["span", 0]
  },
})
const callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    tone: {
      default: "blue",
      parseHTML: (el) => el.dataset.tone || "blue",
      renderHTML: (a) => ({ "data-tone": a.tone }),
    },
  }),
  parseHTML: () => [{ tag: "aside[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "aside",
    mergeAttributes(HTMLAttributes, { "data-callout": "", class: "yu-callout" }),
    0,
  ],
})
const fold = Node.create({
  name: "fold",
  group: "block",
  content: "block+",
  defining: true,
  isolating: true,
  addAttributes: () => ({
    label: {
      default: "折叠内容",
      parseHTML: (el) => el.getAttribute("data-label"),
      renderHTML: (a) => ({ "data-label": a.label }),
    },
    expanded: {
      default: false,
      parseHTML: (el) => el.hasAttribute("open"),
      renderHTML: (a) => (a.expanded ? { open: "" } : {}),
    },
  }),
  parseHTML: () => [{ tag: "details[data-label]", contentElement: "div" }],
  renderHTML: ({ node, HTMLAttributes }) => [
    "details",
    HTMLAttributes,
    ["summary", String(node.attrs.label)],
    ["div", 0],
  ],
  addNodeView() {
    return ({ node, view, editor, getPos }) => {
      const doc = view.dom.ownerDocument,
        dom = doc.createElement("details"),
        title = doc.createElement("summary"),
        contentDOM = doc.createElement("div")
      title.contentEditable = "false"
      dom.append(title, contentDOM)
      dom.dataset.id = node.attrs.id || ""
      title.textContent = node.attrs.label
      dom.open = node.attrs.expanded
      title.onclick = (e) => {
        if (!editor.isEditable) return
        e.preventDefault()
        const pos = getPos()
        if (view.composing || pos == null) return
        view.dispatch(view.state.tr.setNodeAttribute(pos, "expanded", !dom.open))
      }
      return {
        dom,
        contentDOM,
        stopEvent: (e) => title.contains(e.target as globalThis.Node),
        ignoreMutation: (m) => m.type === "attributes" && m.target === dom,
        update(next) {
          if (next.type !== node.type) return false
          dom.dataset.id = next.attrs.id || ""
          if (title.textContent !== next.attrs.label) title.textContent = next.attrs.label
          if (editor.isEditable) dom.open = next.attrs.expanded
          return true
        },
      }
    }
  },
})
const columns = Node.create({
  name: "columns",
  group: "block",
  content: "column{2,}",
  isolating: true,
  parseHTML: () => [{ tag: "section[data-columns]" }],
  renderHTML: ({ HTMLAttributes }) => [
    "section",
    mergeAttributes(HTMLAttributes, { "data-columns": "" }),
    0,
  ],
})
const column = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  addAttributes: () => ({
    weight: {
      default: 1,
      parseHTML: (el) => Number(el.dataset.weight) || 1,
      renderHTML: (a) => ({
        "data-weight": a.weight,
        style: "flex:" + Math.min(100, Math.max(0.01, Number(a.weight) || 1)) + " 1 0%",
      }),
    },
  }),
  parseHTML: () => [{ tag: "section[data-weight]" }],
  renderHTML: ({ HTMLAttributes }) => ["section", HTMLAttributes, 0],
})
type BookmarkRenderer = (
  dom: HTMLElement, link: HTMLAnchorElement, attrs: Record<string, unknown>,
  view: import("@tiptap/pm/view").EditorView,
) => void
type FileDetail = (label: string, size: unknown) => string
type CardView = (props: import("@tiptap/core").NodeViewRendererProps) => import("@tiptap/pm/view").NodeView | undefined
function card(inline: boolean, editableCards: boolean, renderBookmark?: BookmarkRenderer, customView?: CardView, fileDetail?: FileDetail) {
  const tag = inline ? "yu-inline" : "yu-card"
  return Node.create({
    name: inline ? "yuInline" : "yuCard",
    inline,
    group: inline ? "inline" : "block",
    atom: true,
    selectable: true,
    addAttributes: () => ({
      documentId: hidden(),
      blockId: hidden(),
      kind: hidden("unknown"),
      label: hidden(""),
      detail: hidden(""),
      url: hidden(""),
      source: hidden(""),
      tone: hidden("blue"),
      file: hidden(),
    }),
    parseHTML: () => [{ tag, getAttrs: (el) => imports.get(el) ?? false }],
    renderHTML: ({ node }) => [
      inline ? "span" : "div",
      String(node.attrs.label || "") + (node.attrs.detail ? " " + node.attrs.detail : ""),
    ],
    renderText: ({ node }) => String(node.attrs.label || ""),
    addNodeView() {
      return (props) => {
        const custom = customView?.(props)
        if (custom) return custom
        const { node, view, getPos, editor } = props
        const doc = view.dom.ownerDocument,
          dom = doc.createElement(inline ? "span" : "div")
        const { kind, label, detail, url, file, tone } = node.attrs
        dom.className = inline ? "yu-inline" : "yu-card"
        dom.dataset.kind = kind
        dom.dataset.id = node.attrs.id || ""
        dom.dataset.tone = tone
        dom.contentEditable = "false"
        const action = (type: string) => {
          const pos = getPos()
          if (pos == null || view.composing) return
          view.dom.dispatchEvent(
            new doc.defaultView!.CustomEvent("yu-card-action", {
              detail: { type, pos, node },
              bubbles: true,
            }),
          )
        }
        const fileRow = file && !inline && (kind === "file" || kind === "localdoc")
          ? fileDetail?.(String(label), file.size) : undefined
        if (kind === "math") {
          try {
            renderFormula(dom, String(label), !inline)
          } catch {
            dom.textContent = String(label)
            dom.title = "公式无法渲染，已显示源码"
          }
        } else {
          const title = doc.createElement(inline ? "span" : "strong")
          title.textContent = String(label)
          dom.append(title)
          if ((detail || fileRow) && !inline) {
            const desc = doc.createElement("div")
            desc.textContent = fileRow ?? String(detail)
            dom.append(desc)
          }
        }
        if (editor.isEditable && editableCards && ["math", "date", "status"].includes(kind)) {
          dom.title = kind === "status" ? "点击编辑" : "双击编辑"
          if (kind === "status") dom.onclick = () => action("edit")
          else dom.ondblclick = () => action("edit")
        }
        if (kind === "note") {
          dom.style.cursor = "pointer"
          dom.onclick = () => action("note")
        }
        if (url && /^https?:\/\//i.test(url)) {
          const a = doc.createElement("a")
          a.href = url
          a.textContent = inline ? " ↗" : "打开来源"
          a.rel = "noopener noreferrer"
          a.target = "_blank"
          a.onclick = (e) => {
            e.preventDefault()
            action("url")
          }
          if (kind === "bookmark" && !inline && renderBookmark) renderBookmark(dom, a, node.attrs, view)
          else dom.append(a)
        }
        if (file && !inline) {
          const button = doc.createElement("button")
          button.type = "button"
          if (fileRow) {
            button.className = "attachment-open"
            button.title = "查看附件"
            button.setAttribute("aria-label", "查看附件 " + label)
          } else button.textContent = editableCards ? "查看附件" : "保存附件"
          button.onclick = () => action("file")
          dom.append(button)
        }
        return {
          dom,
          stopEvent: (e) => (e.target as Element).closest?.("button,a") != null,
          ignoreMutation: () => true,
        }
      }
    },
  })
}
export const richBlocks = (editableCards = false, renderBookmark?: BookmarkRenderer, customView?: CardView, fileDetail?: FileDetail) => [
  styles,
  ...scripts,
  gradient,
  callout,
  fold,
  columns,
  column,
  card(true, editableCards),
  card(false, editableCards, renderBookmark, customView, fileDetail),
]
