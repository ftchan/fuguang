import test from "node:test"
import assert from "node:assert/strict"
import { JSDOM } from "jsdom"
import { parsePage } from "../src/components/bookmarkPreview"
import { importedPreview, renderBookmark } from "../src/components/bookmarkCard"

const doc = new JSDOM("").window.document
const url = "https://example.org/post"
test("bookmark renders saved Lake metadata as text without changing attrs or destination", async () => {
  const detail = { url, title: "网页标题", desc: "摘要 <img src=x>", belong: "专栏" }
  const attrs = { label: url, url, source: JSON.stringify({ name: "bookmarklink", value: { detail } }) }
  const dom = doc.createElement("div")
  const link = doc.createElement("a")
  link.href = url
  renderBookmark(dom, link, attrs)
  assert.equal(link.href, url)
  assert.equal(dom.querySelector("strong")?.textContent, detail.title)
  assert.equal(dom.querySelector("span")?.textContent, detail.desc)
  assert.equal(dom.querySelector("img,button"), null)
  assert.equal(attrs.label, url)
  assert.equal(importedPreview(attrs, url + "2").summary, "")
  assert.equal(importedPreview({ source: "{" }, url).summary, "")
})
test("extracts article text without a description and bounds the excerpt", async () => {
  const result = await parsePage(`<title>文章的完整标题</title><nav>导航</nav><article><p>${"这是一段足够长的正文。".repeat(40)}</p></article>`, doc)
  assert.equal(result.title, "文章的完整标题")
  assert.match(result.summary, /^这是一段.*…$/)
  assert.equal(result.summary.length, 140)
})
test("uses metadata for short pages, preserves title without summary", async () => {
  assert.deepEqual(await parsePage('<meta property="og:title" content="标题"><meta name="description" content="简短   介绍">', doc), {title:"标题",summary:"简短 介绍"})
  assert.deepEqual(await parsePage("<title>空白</title>", doc), {title:"空白",summary:""})
})

test("portal pages prefer mixed-case description metadata over feed headlines", async () => {
  const html = '<title>门户首页</title><meta name=Description content="全天资讯与搜索服务。">' +
    '<main><h1>头条新闻</h1><p>' + "新闻内容。".repeat(100) + '</p></main>'
  assert.deepEqual(await parsePage(html, doc), { title: "门户首页", summary: "全天资讯与搜索服务。" })
})

test("Twitter and JSON-LD fill missing fields without mixing in publisher names", async () => {
  const page = await parsePage(`<meta name="twitter:title" content="分享标题">
    <script type="application/ld+json">malformed</script>
    <script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"网站","description":"通用简介"},
    {"@type":"NewsArticle","headline":"文章","description":"文章简介"}]}</script>`, doc)
  assert.deepEqual(page, { title: "分享标题", summary: "文章简介" })
})

test("challenge, login and script-only shells cannot become article excerpts", async () => {
  await assert.rejects(parsePage("<h1>火山引擎</h1>正在进行安全检测...", doc))
  await assert.rejects(parsePage("<title>Just a moment...</title><p>loading</p>", doc))
  assert.deepEqual(await parsePage("<script>document.title='foo'</script>", doc), { title:"", summary:"" })
})

test("link-only and title-only cards keep the original destination", () => {
  for (const label of [url, "文章标题"]) {
    const dom = doc.createElement("div")
    const a = doc.createElement("a")
    a.href = url
    renderBookmark(dom, a, { url, label })
    assert.equal(a.href, url)
    assert.equal(a.querySelector("strong")?.textContent, label === url ? "example.org" : label)
    assert.equal(a.querySelector(".bookmark-source")?.textContent, label === url ? url : "example.org")
    assert.equal(a.querySelector(".bookmark-summary")?.textContent, "")
  }
})

test("concurrent paste shares the request and renders a script shell at most once", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis,"window")
  Object.defineProperty(globalThis, "window", { configurable:true, value:doc.defaultView })
  const calls: string[] = []
  ;(doc.defaultView as any).__TAURI_INTERNALS__ = { invoke: async (cmd: string) => {
    calls.push(cmd)
    if (cmd === "bookmark_html") return "<script>/* inline shell */</script>"
    return '<title>异步标题</title><meta name="description" content="异步简介"><script></script>'
  }}
  try {
    const { fetchPreview } = await import("../src/components/bookmarkPreview")
    const a = fetchPreview(url,doc)
    const b = fetchPreview(url,doc)
    assert.equal(a,b)
    assert.deepEqual(await a,{ title:"异步标题", summary:"异步简介" })
    assert.deepEqual(calls,["bookmark_html","render_bookmark"])
  } finally {
    delete (doc.defaultView as any).__TAURI_INTERNALS__
    if (original) Object.defineProperty(globalThis,"window",original)
    else Reflect.deleteProperty(globalThis,"window")
  }
})
