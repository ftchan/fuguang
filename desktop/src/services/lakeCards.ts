import { mapAttributes, readMindMap } from "./mindMap"
import { importedElement } from "@yumo/editor-core/richBlocks.ts"
import { internalLink } from "@yumo/core/domain/knowledge.ts"

type Source = Record<string, any>
export type LakeContext = {
  warnings: Set<string>
  targets: Map<string, string>
  files: Map<string, { name: string; size: number }>
}
export function safeLink(value: unknown) {
  if (typeof value !== "string") return
  try {
    const url = new URL(value)
    if (["http:", "https:", "mailto:"].includes(url.protocol) && !url.username && !url.password)
      return url.href
  } catch {
    /* keep the label */
  }
}
const string = (value: unknown) => (typeof value === "string" ? value : "")
const palette = ["blue", "green", "red", "purple", "yellow"]
export function persistentLink(value: unknown) {
  const href = safeLink(value)
  return href &&
    !/[?&](?:signature|access_token|x-amz-signature|x-oss-signature|ossaccesskeyid)=/i.test(href)
    ? href
    : undefined
}
function sourceJSON(name: string, value: Source) {
  // Do not persist short-lived signed download URLs or an unlocked copy of locked content.
  return JSON.stringify({ name, value }, (key, v) =>
    ["downloadSrc", "originData", "users"].includes(key)
      ? undefined
      : typeof v === "string" && /^https?:/i.test(v)
        ? persistentLink(v)
        : v,
  )
}
function dataTable(doc: Document, content: Source) {
  const sheet = content?.sheet?.[0],
    cols = sheet?.columns
  if (
    !Array.isArray(cols) ||
    !cols.length ||
    !Array.isArray(content.records) ||
    cols.length * (content.records.length + 1) > 100000
  )
    throw Error()
  const table = doc.createElement("table")
  const row = (values: string[], header = false) => {
    const tr = doc.createElement("tr")
    for (const v of values) {
      const cell = doc.createElement(header ? "th" : "td")
      cell.textContent = v
      tr.append(cell)
    }
    table.append(tr)
  }
  row(
    cols.map((c) => string(c.name)),
    true,
  )
  for (const record of content.records) {
    const values = typeof record.data === "string" ? JSON.parse(record.data) : record.data
    row(
      cols.map((c) => {
        const v = values?.[c.id]?.value
        if (v == null) return ""
        const format = (x: any) =>
          String(
            c.options?.find((o: Source) => o.id === x)?.value ??
              (typeof x === "object" ? x?.name || x?.text || JSON.stringify(x) : x),
          )
        return Array.isArray(v) ? v.map(format).join("、") : format(v)
      }),
    )
  }
  return table
}

function diagram(d: Source) {
  const items = d.diagramData?.body
  if (!Array.isArray(items)) return ""
  const kinds = items.map((x) => x.type)
  return kinds.includes("mindmap")
    ? "思维导图"
    : items.some((x) => x.category || x.shape === "actor") || string(d.search).includes("用例")
      ? "UML 图"
      : !d.src && kinds.includes("line")
        ? "流程图"
        : "画板"
}
function unnestLists(root: DocumentFragment) {
  // Yuque wraps indented siblings in otherwise empty lists.
  for (const wrapper of root.querySelectorAll("ol.ne-list-wrap,ul.ne-list-wrap")) {
    if (!root.contains(wrapper)) continue
    const list = wrapper.querySelector("li")?.parentElement
    const prior = wrapper.previousElementSibling
    if (!list || !prior?.matches("ol,ul")) continue
    let parent = prior
    while (
      parent.lastElementChild?.lastElementChild?.matches("ol,ul") &&
      Number(list.getAttribute("ne-level")) >
        Number(parent.lastElementChild.lastElementChild.getAttribute("ne-level"))
    )
      parent = parent.lastElementChild.lastElementChild
    if (!parent.lastElementChild?.matches("li")) continue
    const last = parent.lastElementChild.lastElementChild
    if (last?.tagName === list.tagName && last.getAttribute("ne-level") === list.getAttribute("ne-level"))
      last.append(...list.children)
    else parent.lastElementChild.append(list)
    wrapper.remove()
  }
}

export function lakeStructure(root: DocumentFragment, asl: string, context: LakeContext) {
  const doc = root.ownerDocument
  const template = doc.createElement("template")
  template.innerHTML = asl
  const elements = new Map(Array.from(root.querySelectorAll<HTMLElement>("[id]"), (el) => [el.id, el]))
  const attrs = new WeakMap<Element, Source>()
  const add = (el: Element, data: Source) => {
    attrs.set(el, data)
    importedElement(el, data)
  }
  const card = (anchor: Element | undefined, inline: boolean, data: Source) => {
    const el = doc.createElement(inline ? "yu-inline" : "yu-card")
    add(el, data)
    if (anchor) {
      el.id = anchor.id
      anchor.replaceWith(el)
    } else root.append(el)
    return el
  }
  unnestLists(root)
  for (const c of template.content.querySelectorAll("card[name]")) {
    const name = c.getAttribute("name")!
    if (["checkbox", "hr"].includes(name)) continue
    let d: Source
    try {
      d = JSON.parse(decodeURIComponent((c.getAttribute("value") || "").replace(/^data:/, "")))
      if (!d || typeof d !== "object") throw Error()
    } catch {
      context.warnings.add("部分卡片数据无效，保留展示内容")
      continue
    }
    let el = elements.get(d.id)
    if (el && !root.contains(el)) continue
    // Legacy Lake exports also encode the entire HTML table as a card.
    // Keep the real cells and allow nested cards to resolve against them.
    if (name === "table" && el?.matches("table")) continue
    if (name === "codeblock") el = el?.querySelector("pre") ?? el
    if (name === "image" && !el) {
      const src = safeLink(d.src)
      if (
        src &&
        Array.from(root.querySelectorAll("img")).some((img) => safeLink(img.getAttribute("src")) === src)
      )
        continue
    }
    if (name === "image" && !el && persistentLink(d.src)) {
      const img = doc.createElement("img")
      img.src = persistentLink(d.src)!
      root.append(img)
      el = img
    }
    const source = sourceJSON(name, d)
    const href = persistentLink(
      el?.matches("a") ? el.getAttribute("href") : el?.querySelector("a")?.getAttribute("href"),
    )
    const url = href || persistentLink(d.url) || persistentLink(d.src) || ""
    const label = el?.textContent?.trim() || ""
    if (name === "image" && el?.tagName === "IMG") {
      add(el, {
        caption: d.showTitle ? string(d.title) : "",
        lakeImage: source,
        pictureAlign: ["left", "center", "right"].includes(d.align) ? d.align : null,
      })
    } else if (name === "codeblock" && el?.tagName === "PRE") {
      add(el, {
        codeName: string(d.name),
        lineNumbers: d.lineNumbers === true,
        wrapCode: d.autoWrap === true,
        foldCode: d.collapsed === true,
        codeTheme: /dark/i.test(d.theme) ? "atom-one-dark" : "github-light",
        lakeCode: source,
      })
    } else if (name === "bookmarklink") {
      card(el, false, { kind: "bookmark", label: string(d.title) || label || url || "书签", url, source })
    } else if (name === "math" && d.code)
      card(el, c.getAttribute("type") === "inline", { kind: "math", label: string(d.code) })
    else if (name === "dateCard")
      card(el, true, { kind: "date", label: label || string(d.date) || "日期", source })
    else if (name === "label")
      card(el, true, {
        kind: "status",
        label: string(d.label) || label,
        source,
        tone: palette[Number(d.colorIndex) % 5],
      })
    else if (name === "mention")
      card(el, true, { kind: "mention", label: label || "@" + string(d.name), url, source })
    else if (name === "dataTable") {
      try {
        const table = dataTable(doc, d.content)
        add(table, { lakeTable: source })
        if (el) el.replaceWith(table)
        else root.append(table)
        context.warnings.add("多维表格已转为可编辑表格，保留原视图数据")
      } catch {
        card(el, false, { kind: name, label: "多维表格", source, detail: label })
        context.warnings.add("部分多维表格仅保留原始数据")
      }
    } else if (name === "board" || name === "diagram") {
      const map = name === "board" && readMindMap(source)
      if (map) {
        card(el, false, mapAttributes(map))
        continue
      }
      const title = diagram(d) || (name === "diagram" ? "文本绘图" : "画板")
      if (el?.tagName === "IMG") add(el, { lakeImage: source, caption: title })
      else
        card(el, false, {
          kind: name,
          label: title,
          detail: string(d.search) || string(d.code) || "已保留源数据",
          url,
          source,
        })
      context.warnings.add("绘图保留源数据及可用预览，暂不支持图形编辑")
    } else if (["file", "localdoc", "video", "audio", "thirdparty"].includes(name)) {
      const fileName = string(d.name) || label || "外部媒体"
      const direct = safeLink(d.downloadSrc) || safeLink(d.src)
      const canDownload =
        (d.download == null || d.download === true) &&
        direct &&
        /^https:\/\/(cdn\.nlark\.com|lark-assets-prod-aliyun\.oss-cn-hangzhou\.aliyuncs\.com)\/yuque\//.test(
          direct,
        )
      const data: Source = { kind: name, label: fileName, detail: "外部资源", url, source }
      if (canDownload) {
        context.files.set(direct, { name: fileName, size: Number(d.size) || 0 })
        data.download = direct
      } else context.warnings.add("部分附件或媒体仅保留来源链接和描述")
      card(el, false, data)
    } else {
      const title =
        ({ vote: "投票", checkIn: "打卡", lockedtext: "加密文本" } as Record<string, string>)[name] ||
        "语雀卡片 · " + name
      const detail =
        name === "lockedtext"
          ? "需在语雀解锁"
          : [
              string(d.title),
              string(d.buttonText),
              ...(Array.isArray(d.items) ? d.items.map((i: Source) => string(i?.value)) : []),
            ]
              .filter(Boolean)
              .join("\n")
      card(el, false, { kind: name, label: title, detail: detail || "已保留源数据", url, source })
      context.warnings.add(title + "保留为只读卡片")
    }
  }
  for (const a of root.querySelectorAll("a[href]")) {
    const url = safeLink(a.getAttribute("href"))
    if (!url) continue
    const target = new URL(url),
      id = context.targets.get(target.origin + target.pathname.replace(/\/$/, ""))
    if (id)
      card(a, true, {
        kind: "note",
        label: a.textContent || "引用文档",
        url: internalLink({ documentId: id, blockId: target.hash.slice(1) || undefined }),
        documentId: id,
        blockId: target.hash.slice(1) || null,
      })
  }
  return attrs
}
