import { closeHistory } from "@tiptap/pm/history"
import { insertCard } from "./cardInsertion"
import type { EditorView } from "@tiptap/pm/view"
import { isTauri } from "@tauri-apps/api/core"
import { clean, excerpt, fetchPreview, type Preview } from "./bookmarkPreview"

export function importedPreview(attrs: Record<string, unknown>, url: string) {
  let saved
  try {
    const source = JSON.parse(String(attrs.source))
    const detail = source?.value?.detail
    if (source?.name === "bookmarklink" && (detail?.url || source.value.src) === url) saved = detail
  } catch {
    // Older bookmarks may have only a URL.
  }
  const label = clean(attrs.label)
  return {
    title: clean(saved?.title) || (label !== url ? label : ""),
    summary: excerpt(clean(attrs.detail) || clean(saved?.desc)),
    site: clean(saved?.belong),
  }
}

const previews = new Map<string, Preview>()

// Only the node created by this paste may start a request. Rendering a saved
// document, importing a notebook, undoing and redoing never fetch remote URLs.
const pasted = new WeakSet<object>()

export function pasteBookmark(view: EditorView, text: string) {
  const { state } = view
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type.name !== "paragraph" ||
      (state.storedMarks ?? $from.marks()).some(mark => mark.type.spec.code)) return false
  const url = text.trim()
  if (!/^https?:\/\/[^\s<>"\\]+$/i.test(url)) return false
  let address: URL
  try {
    address = new URL(url)
  } catch {
    return false
  }
  if (address.username || address.password) return false
  const { yuCard } = state.schema.nodes
  let preview = previews.get(url)
  if (!preview) {
    state.doc.descendants(node => {
      if (preview) return false
      if (node.type === yuCard && node.attrs.kind === "bookmark" && node.attrs.url === url) {
        const saved = importedPreview(node.attrs, url)
        if (saved.summary) preview = saved
      }
    })
  }
  const tr = state.tr
  const card = insertCard(tr, {
    kind: "bookmark", url, label: preview?.title || url, detail: preview?.summary || "",
  })
  if (!card) return false
  if (!preview) pasted.add(card.attrs)
  view.dispatch(closeHistory(tr.setMeta("paste", true)).scrollIntoView())
  pasted.delete(card.attrs)
  view.dispatch(closeHistory(view.state.tr))
  return true
}

function savePreview(view: EditorView, attrs: Record<string, unknown>, result: Preview) {
  if (view.isDestroyed || !view.editable || !attrs.id || attrs.source) return
  const { tr } = view.state
  tr.doc.descendants((node, pos) => {
    if (node.type.name !== "yuCard" || node.attrs.kind !== "bookmark" ||
        node.attrs.id !== attrs.id || node.attrs.url !== attrs.url || node.attrs.detail) return
    if (result.title && result.title !== node.attrs.label) tr.setNodeAttribute(pos, "label", result.title)
    if (result.summary) tr.setNodeAttribute(pos, "detail", result.summary)
  })
  if (tr.docChanged) view.dispatch(tr.setMeta("addToHistory", false))
}

export function renderBookmark(dom: HTMLElement, link: HTMLAnchorElement, attrs: Record<string, unknown>, view?: EditorView) {
  const url = String(attrs.url)
  let address: URL
  try {
    address = new URL(url)
  } catch {
    dom.append(link)
    return
  }
  const doc = dom.ownerDocument
  const saved = importedPreview(attrs, url)
  const preview = previews.get(url)
  const title = doc.createElement("strong")
  const summary = doc.createElement("span")
  const source = doc.createElement("span")
  summary.className = "bookmark-summary"
  source.className = "bookmark-source"
  if (saved.site && saved.site !== address.hostname) {
    const site = doc.createElement("span")
    site.textContent = saved.site
    source.append(site, " · ")
  }
  const destination = doc.createTextNode("")
  source.append(destination)
  function show(result?: Preview) {
    const heading = saved.title || result?.title
    title.textContent = heading || address.hostname
    summary.textContent = saved.summary || result?.summary || ""
    destination.data = heading ? address.hostname : url
  }
  show(preview)
  const arrow = doc.createElement("span")
  arrow.className = "bookmark-arrow"
  arrow.setAttribute("aria-hidden", "true")
  arrow.textContent = "↗"
  link.title = url
  link.className = "bookmark-link"
  link.onauxclick = (event) => {
    if (event.button !== 1) return
    event.preventDefault()
    link.click()
  }
  link.replaceChildren(title, summary, source, arrow)
  dom.replaceChildren(link)
  if (!summary.textContent && isTauri() && ["http:", "https:"].includes(address.protocol)) {
    const button = doc.createElement("button")
    button.type = "button"
    button.textContent = saved.title || preview ? "重新解析" : "解析网页"
    button.title = url
    const load = async () => {
      button.disabled = true
      button.textContent = "正在解析…"
      try {
        const result = await fetchPreview(url, doc)
        if (!result.title && !result.summary) throw new Error("网页暂无可用信息")
        if (previews.size >= 100) previews.delete(previews.keys().next().value!)
        previews.set(url, result)
        show(result)
        if (result.summary) button.remove()
        else {
          button.disabled = false
          button.textContent = "重新解析"
          button.title = "网页未提供摘要"
        }
        if (view) savePreview(view, attrs, result)
      } catch (error) {
        button.disabled = false
        button.textContent = "重新解析"
        button.title = typeof error === "string" ? error : "网页暂无可用摘要"
      }
    }
    button.onclick = load
    dom.append(button)
    if (pasted.delete(attrs)) void load()
  }
}
