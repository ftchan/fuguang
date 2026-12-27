import { stableJson } from "@yumo/sync-core/SyncEngine.ts"
import { lakeStructure, persistentLink, safeLink, type LakeContext } from "./lakeCards"
import { importedElement, importAttrs } from "@yumo/editor-core/richBlocks.ts"
import { lakeSheet } from "./lakeSheet"
import { unpackTar } from "modern-tar"
import { parse } from "yaml"
import { getSchema } from "@tiptap/core"
import { DOMParser as EditorParser } from "@tiptap/pm/model"
import { extensions } from "../components/editorExtensions"
import { storedContent } from "./data"
import type { ContentEnvelope, ContentNode } from "@yumo/core/domain/document.ts"

interface LakeDoc {
  slug: string
  title: string
  format: string
  body_asl?: string
  body_draft_asl?: string
  body: string
  body_draft?: string
  created_at?: string
  updated_at?: string
  published_at?: string | null
}
interface Toc {
  type: string
  uuid: string
  title: string
  parent_uuid?: string
  url?: string
}
type Body = DocumentFragment | ContentNode
interface Page {
  id: string
  warnings: string[]
  doc: LakeDoc
  body: Body
  draft?: Body
}
export interface LakeEntry {
  key: string
  parent?: string
  title: string
  page?: Page
}

// Templates stay inert. Never mount archive HTML or trust its asset IDs, styles or embeds.
function prepare(html: string, images: Set<string>, asl: string, context: LakeContext) {
  const template = document.createElement("template")
  template.innerHTML = html
  const root = template.content
  root
    .querySelectorAll("script,style,iframe,object,embed,form,link,meta,svg,math,base,template")
    .forEach((el) => el.remove())
  const attributes = lakeStructure(root, asl, context)
  const layout = new WeakMap<Element, Record<string, string>>()
  for (const block of root.querySelectorAll<HTMLElement>(
    "div.ne-alert,div.ne-quote,article.lake-columns,article.lake-column-item,details.lake-collapse",
  )) {
    const tag = block.matches(".ne-alert")
      ? "aside"
      : block.matches(".ne-quote")
        ? "blockquote"
        : block.matches("details")
          ? "details"
          : "section"
    const replacement = block.ownerDocument.createElement(tag)
    replacement.id = block.id
    if (tag === "aside") {
      const tone =
        (
          { color1: "blue", color2: "green", color3: "yellow", color4: "red", color5: "purple" } as Record<
            string,
            string
          >
        )[block.dataset.type || ""] || "blue"
      layout.set(replacement, { "data-callout": "", "data-tone": tone })
    } else if (tag === "details") {
      const summary = block.querySelector(":scope > summary")
      const content = block.ownerDocument.createElement("div")
      layout.set(replacement, {
        "data-label": summary?.textContent || "折叠内容",
        ...(block.hasAttribute("open") && block.getAttribute("open") !== "false" ? { open: "" } : {}),
      })
      summary?.remove()
      content.append(...block.childNodes)
      block.append(content)
    } else if (tag === "section") {
      layout.set(
        replacement,
        block.matches(".lake-columns")
          ? { "data-columns": "" }
          : { "data-weight": String(parseFloat(block.style.flex) || 1) },
      )
    }
    replacement.append(...block.childNodes)
    block.replaceWith(replacement)
  }
  // The editor uses block images. Avoid creating an empty paragraph around every image.
  for (const p of root.querySelectorAll("p")) {
    if (p.childNodes.length === 1 && p.firstElementChild?.matches("img,yu-card"))
      p.replaceWith(p.firstElementChild)
  }
  const nodes = Array.from(root.querySelectorAll<HTMLElement>("*"))
  for (const el of nodes.reverse()) {
    if (el.tagName === "INPUT") continue
    const href = el.tagName === "A" && persistentLink(el.getAttribute("href"))
    const src = el.tagName === "IMG" && safeLink(el.getAttribute("src"))
    const task = el.matches("ul.ne-tl")
    const item = el.matches("li") && el.querySelector(":scope > input[type=checkbox]")
    const checked = item && item.hasAttribute("checked") && item.getAttribute("checked") !== "false"
    const language = el.tagName === "PRE" && el.getAttribute("data-language")
    const style = el.style
    const { color, backgroundColor, fontSize, textAlign, lineHeight, textIndent, verticalAlign, height } =
      style
    const id = el.id
    const strike = style.textDecoration.includes("line-through")
    const underline = style.textDecoration.includes("underline")
    const stops = style.backgroundImage.match(/rgba?\([\d.,% ]+\)|#[a-f\d]{6}/gi)
    const code = attributes.get(el)
    for (const attr of Array.from(el.attributes)) {
      if (
        ["width", "height", "colspan", "rowspan", "start"].includes(attr.name) &&
        /^\d{1,4}$/.test(attr.value)
      )
        continue
      if (attr.name === "alt" && el.tagName === "IMG") continue
      el.removeAttribute(attr.name)
    }
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(id)) el.dataset.id = id
    for (const [key, value] of Object.entries(layout.get(el) ?? {})) el.setAttribute(key, value)
    Object.assign(style, {
      color,
      backgroundColor,
      fontSize,
      textAlign,
      lineHeight,
      textIndent,
      verticalAlign,
    })
    if (el.tagName === "TR") style.height = height
    if (el.matches("td,th") && el.getAttribute("width") && Number(el.getAttribute("colspan") || 1) === 1)
      el.setAttribute("colwidth", el.getAttribute("width")!)
    if (el.tagName === "SPAN") {
      if (stops?.length === 2) el.dataset.yuGradient = stops.join("|")
      for (const tag of [strike ? "s" : "", underline ? "u" : "", backgroundColor ? "mark" : ""]) {
        if (!tag) continue
        const wrapper = el.ownerDocument.createElement(tag)
        if (tag === "mark") {
          wrapper.dataset.color = backgroundColor
          wrapper.style.backgroundColor = backgroundColor
        }
        wrapper.append(...el.childNodes)
        el.append(wrapper)
      }
    }
    if (code?.codeTheme) {
      el.dataset.codeTheme = code.codeTheme
      el.dataset.codeName = code.codeName
    }

    if (href) el.setAttribute("href", href)
    if (task) el.dataset.type = "taskList"
    if (item) {
      el.dataset.type = "taskItem"
      el.dataset.checked = String(checked)
    }
    if (language && /^[\w+-]+$/.test(language))
      el.querySelector("code")?.setAttribute("class", "language-" + language)

    if (el.tagName === "IMG") {
      if (src && src.startsWith("https://cdn.nlark.com/")) {
        images.add(src)
        el.setAttribute("src", src)
      } else replaceImage(el, persistentLink(src))
    }
  }
  root.querySelectorAll("input").forEach((el) => el.remove())
  return root
}

function replaceImage(el: Element, href?: string) {
  const link = el.ownerDocument.createElement("a")
  link.textContent = el.getAttribute("alt") || (href ? "查看原图" : "[图片不可用]")
  if (href) link.setAttribute("href", href)
  el.replaceWith(link)
}

let parser: EditorParser | undefined
export function lakeContent(
  root: Body,
  assets: Map<string, string>,
  files = new Map<string, unknown>(),
): ContentEnvelope {
  parser ??= EditorParser.fromSchema(getSchema(extensions))
  if ("type" in root) {
    const node = parser.schema.nodeFromJSON(root)
    node.check()
    return { type: "richtext", schemaVersion: 1, payload: node.toJSON() }
  }
  for (const card of root.querySelectorAll("yu-card")) {
    const data = importAttrs(card)
    if (!data?.download) continue
    const { download, ...attrs } = data
    const file = files.get(download)
    importedElement(card, file ? { ...attrs, file, detail: "本地附件" } : attrs)
  }
  for (const img of root.querySelectorAll("img")) {
    const url = img.getAttribute("src")!
    const id = assets.get(url)
    if (id) img.setAttribute("assetId", id)
    else if (importAttrs(img)?.lakeImage) {
      const el = img.ownerDocument.createElement("yu-card")
      importedElement(el, {
        kind: "preview",
        label: importAttrs(img)?.caption || "查看原图",
        url: persistentLink(url),
        source: importAttrs(img)?.lakeImage,
      })
      img.replaceWith(el)
    } else replaceImage(img, persistentLink(url))
  }
  const node = parser.parse(root)
  node.check()
  return {
    type: "richtext",
    schemaVersion: 1,
    payload: storedContent(node.toJSON()),
  }
}

function cardValues(asl = "") {
  const template = document.createElement("template")
  template.innerHTML = asl
  return stableJson(
    Array.from(template.content.querySelectorAll("card[name]"), (card) => {
      const value = card.getAttribute("value") || ""
      try {
        return [card.getAttribute("name"), JSON.parse(decodeURIComponent(value.replace(/^data:/, "")))]
      } catch {
        return [card.getAttribute("name"), value]
      }
    }),
  )
}

export async function parseLakebook(bytes: Uint8Array) {
  const files = new Map<string, Uint8Array>()
  for (const { header, data } of await unpackTar(bytes, { strict: true })) {
    if (!data || !header.name.endsWith(".json")) continue
    const name = header.name.split("/").pop()!
    if (files.has(name)) throw new Error("知识库中存在重名文件")
    files.set(name, data)
  }
  const decoder = new TextDecoder("utf8", { fatal: true })
  function read(name: string) {
    const data = files.get(name)
    if (!data) throw new Error("知识库缺少索引或正文文件")
    return JSON.parse(decoder.decode(data))
  }
  const meta = JSON.parse(read("$meta.json").meta)
  const toc: Toc[] = parse(meta.book.tocYml, {
    maxAliasCount: 0,
    schema: "failsafe",
  })
  const documents = new Map<string, LakeDoc>()
  for (const { slug } of meta.docs) {
    const doc: LakeDoc = read(slug + ".json").doc
    if (!slug || doc.slug !== slug || documents.has(slug) || typeof doc.body !== "string")
      throw new Error("不支持的文档或正文格式")
    documents.set(slug, doc)
  }
  const images = new Set<string>()
  const filesToDownload: LakeContext["files"] = new Map()
  const ids = new Map(Array.from(documents.keys(), (slug) => [slug, crypto.randomUUID()]))
  const targets = new Map<string, string>()
  const path = safeLink(meta.book.path)
  if (path) for (const [slug, id] of ids) targets.set(path.replace(/\/$/, "") + "/" + slug, id)
  const entries: LakeEntry[] = []
  const groups = new Set<string>()
  const keys = new Set<string>()
  async function add(key: string, title: string, parent?: string, doc?: LakeDoc) {
    if (!key || keys.has(key) || (parent && !groups.has(parent))) throw new Error("目录结构无效")
    keys.add(key)
    if (!doc) {
      groups.add(key)
      entries.push({ key, parent, title: title?.trim() || "未命名分组" })
      return
    }
    documents.delete(doc.slug)
    const warnings = new Set<string>()
    const context = { targets, files: filesToDownload, warnings }
    const convert = (value: string, asl = "") => {
      if (doc.format === "lakesheet" && value) return lakeSheet(value, doc.title || title)
      if (doc.format === "lake" || !value) return prepare(value, images, asl, context)
      warnings.add("未识别的文档格式，保留原始正文")
      return {
        type: "doc",
        content: [
          {
            type: "yuCard",
            attrs: {
              kind: "unknown",
              label: doc.title || title,
              detail: "暂不支持该文档格式",
              source: JSON.stringify({ format: doc.format, value, asl }),
            },
          },
        ],
      }
    }
    const body = await convert(doc.body, doc.body_asl)
    const draft =
      typeof doc.body_draft === "string" &&
      (doc.body_draft !== doc.body ||
        (!!doc.body_draft_asl &&
          doc.body_draft_asl !== doc.body_asl &&
          cardValues(doc.body_draft_asl) !== cardValues(doc.body_asl))) &&
      (doc.format !== "lakesheet" || doc.body_draft !== "")
        ? await convert(doc.body_draft, doc.body_draft_asl)
        : undefined
    entries.push({
      key,
      parent,
      title: doc.title?.trim() || title || "无标题笔记",
      page: { id: ids.get(doc.slug)!, warnings: [...warnings], doc, body, draft },
    })
  }
  // Yuque allows children under documents. Represent those branches as a group with its note first.
  const parents = new Set(toc.map((row) => row.parent_uuid))
  for (const row of toc) {
    if (row.type === "META") continue
    const parent = row.parent_uuid || undefined
    if (row.type === "TITLE") await add(row.uuid, row.title, parent)
    else {
      const doc = documents.get(row.url ?? "")
      if (row.type !== "DOC" || !doc) throw new Error("目录缺少对应的笔记")
      if (parents.has(row.uuid)) {
        await add(row.uuid, row.title, parent)
        await add("doc:" + row.uuid, row.title, row.uuid, doc)
      } else await add(row.uuid, row.title, parent, doc)
    }
  }
  for (const doc of documents.values()) await add("extra:" + doc.slug, doc.title, undefined, doc)
  if (!entries.length) throw new Error("知识库为空")
  return { entries, images, files: filesToDownload, name: String(meta.book.name || "").trim() }
}
