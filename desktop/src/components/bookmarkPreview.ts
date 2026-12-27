import { invoke } from "@tauri-apps/api/core"
import { Readability } from "@mozilla/readability"

export const clean = (value: unknown) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : ""

export function excerpt(value: string) {
  const chars = Array.from(value)
  return chars.length > 140 ? chars.slice(0, 139).join("") + "…" : value
}

export type Preview = { title: string; summary: string }
const blocked = /正在进行安全检测|正在检测当前网络环境|请完成安全验证|访问过于频繁|请验证您是人类|checking your browser|verify you are human|enable javascript and cookies to continue/i
const placeholder = /^(?:just a moment|access denied|forbidden|captcha|loading|sign in|log in|安全验证|验证码|登录|请登录|正在加载|页面不存在|403 forbidden|404 not found)[.。…!！\s]*$/i

function valid(value: unknown) {
  const text = clean(value)
  return blocked.test(text) || placeholder.test(text) ? "" : text
}

function description(value: unknown, title: string) {
  const text = valid(value)
  return text && text !== title && !/^https?:\/\//i.test(text) ? excerpt(text) : ""
}

function structured(doc: Document) {
  // Examine top-level entities and @graph, not unrelated authors or suggested articles.
  for (const script of doc.querySelectorAll('script[type="application/ld+json" i]')) {
    try {
      const json = JSON.parse(script.textContent || "")
      const entities = Array.isArray(json) ? json : Array.isArray(json?.["@graph"]) ? json["@graph"] : [json]
      const page = entities.find(item => /^(?:Article|NewsArticle|BlogPosting|TechArticle|Product|Book|VideoObject|Recipe)$/i.test(item?.["@type"]))
        ?? entities.find(item => /^WebPage$/i.test(item?.["@type"]))
        ?? entities.find(item => /^WebSite$/i.test(item?.["@type"]))
      if (page) return { title: valid(page.headline) || valid(page.name), summary: valid(page.description) || valid(page.abstract) }
    } catch {
      // Ignore a malformed block without losing regular metadata.
    }
  }
}

function inspect(html: string, owner: Document) {
  const doc = owner.implementation.createHTMLDocument("")
  doc.documentElement.innerHTML = html
  const inline = !!doc.querySelector('script:not([src]):not([type]),script[type="module"]:not([src]),script[type="text/javascript"]:not([src])')
  const large = doc.getElementsByTagName("*").length > 25000
  const meta = (key: string) => valid(doc.querySelector(
    `meta[property="${key}" i],meta[name="${key}" i]`)?.getAttribute("content"))
  const data = structured(doc)
  const title = (meta("og:title") || meta("twitter:title") || data?.title || valid(doc.title)
    || valid(doc.querySelector("h1")?.textContent) || meta("og:site_name")).slice(0, 200)
  const summary = [meta("og:description"), meta("twitter:description"), data?.summary, meta("description")]
    .map(value => description(value, title)).find(Boolean) || ""
  if (blocked.test(clean(doc.title)) || placeholder.test(clean(doc.title))) throw new Error("站点需要验证")
  if (large || (title && summary)) return { doc, inline: false, text: "", title, summary }
  doc.querySelectorAll("script,style,template,noscript,iframe,object,embed").forEach(el => el.remove())
  const text = clean(doc.body?.textContent)
  if (text.length < 1500 && blocked.test(text)) {
    throw new Error("站点需要验证")
  }
  return { doc, inline, text, title, summary }
}

function articlePreview(page: ReturnType<typeof inspect>): Preview {
  const { doc, text, title, summary } = page
  if (summary || text.length < 24) return { title, summary }
  try {
    const article = new Readability(doc, { maxElemsToParse: 25000, charThreshold: 80 }).parse()
    const heading = title || valid(article?.title).slice(0, 200)
    const body = description(article?.excerpt, heading) || description(article?.textContent, heading)
    return { title: heading, summary: body.length >= 16 ? body : "" }
  } catch {
    return { title, summary }
  }
}

export async function parsePage(html: string, owner: Document, url?: string, dynamic = true): Promise<Preview> {
  const page = inspect(html, owner)
  if (!page.summary && page.text.length >= 24) {
    try {
      const { default: Defuddle } = await import("defuddle")
      const result = new Defuddle(page.doc.cloneNode(true) as Document, {
        url, useAsync: false, removeImages: true,
      }).parse()
      const body = owner.createElement("template")
      body.innerHTML = result.content || ""
      const title = page.title || valid(result.title).slice(0, 200)
      const summary = description(result.description, title) || description(body.content.textContent, title)
      if (title && summary.length >= 24) return { title, summary }
    } catch {
      // Readability can still extract text if the optional parser fails.
    }
  }
  const preview = articlePreview(page)
  if (url && dynamic && page.inline && (!preview.summary || !preview.title)) {
    try {
      const rendered = await invoke<string | null>("render_bookmark", { html })
      if (rendered) {
        const next = await parsePage(rendered, owner, url, false)
        return { title: preview.title || next.title, summary: preview.summary || next.summary }
      }
    } catch {
      // Keep static metadata if the isolated renderer is unavailable.
    }
  }
  return preview
}

const pending = new Map<string, Promise<Preview>>()
export function fetchPreview(url: string, doc: Document) {
  const active = pending.get(url)
  if (active) return active
  const job = invoke<string>("bookmark_html", { url })
    .then(html => parsePage(html, doc, url))
    .finally(() => pending.delete(url))
  pending.set(url, job)
  return job
}
