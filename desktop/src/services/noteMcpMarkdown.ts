import { MarkdownCodec } from "@yumo/core/domain/MarkdownCodec.ts"

export const formatHelp = '支持 Markdown 标题、列表、任务、表格、引用、代码。浮光笔记原生块用独立的三反引号围栏，首行标记与正文换行。yuji-bookmark 内写 JSON {"url":"https://example.org","title":"标题","summary":"摘要"}，仅 url 必填，不抓取网页。yuji-callout blue（也可 green/yellow/red/purple）或 yuji-fold 标题 内写 Markdown，yuji-math 内写 LaTeX。'

function bookmark(source: string) {
  let data: unknown
  try { data = JSON.parse(source) } catch { throw Error("网页卡片需要合法 JSON") }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("网页卡片需要 JSON 对象")
  const { url, title, summary } = data as Record<string, unknown>
  const address = typeof url === "string" && URL.canParse(url) ? new URL(url) : null
  if (typeof url !== "string" || !/^https?:\/\/[^\s<>"\\\u0000-\u001f]+$/i.test(url) ||
      !address || address.username || address.password)
    throw Error("网页卡片需要不含账号密码的 HTTP 或 HTTPS 网址")
  if ((title !== undefined && typeof title !== "string") || (summary !== undefined && typeof summary !== "string") ||
      Object.keys(data).some(key => !["url", "title", "summary"].includes(key)))
    throw Error("网页卡片只接受 url、title、summary 三个文本字段")
  return { kind: "bookmark", url, label: title?.trim() || url, detail: summary?.trim() || "" }
}

// Only MCP interprets these top-level fences. Ordinary Markdown imports and pasted code stay literal.
export async function decodeNoteMarkdown(markdown: string) {
  const codec = new MarkdownCodec()
  const decoded = await codec.decode(markdown)
  const warnings = new Set(decoded.report.warnings)
  for (const node of decoded.content.payload.content ?? []) {
    if (node.type !== "codeBlock") continue
    const info = String(node.attrs?.language ?? "").trim()
    const match = /^yuji-(bookmark|callout|fold|math)(?:\s+(.+))?$/.exec(info)
    if (!match) continue
    const [, kind, arg] = match
    const source = node.content?.[0]?.text?.trim()
    const id = node.attrs?.id
    try {
      if (!source) throw Error("正文不能为空")
      if (kind === "bookmark" || kind === "math") {
        if (arg) throw Error("请把内容放到下一行")
        const attrs = kind === "bookmark" ? bookmark(source) : { kind: "math", label: source }
        node.type = "yuCard"
        node.attrs = { id, ...attrs }
        delete node.content
      } else {
        const tone = arg ?? "blue"
        if (kind === "callout" && !["blue", "green", "yellow", "red", "purple"].includes(tone))
          throw Error("高亮块颜色无效")
        if (kind === "fold" && !arg) throw Error("折叠块需要标题")
        const body = await codec.decode(source)
        for (const warning of body.report.warnings) warnings.add(warning)
        node.type = kind
        node.attrs = kind === "fold" ? { id, label: arg, expanded: false } : { id, tone }
        node.content = body.content.payload.content
      }
    } catch (error) {
      warnings.add("yuji-" + kind + " 已保留为代码块，" + (error instanceof Error ? error.message : "格式错误"))
    }
  }
  decoded.report.warnings = [...warnings]
  return decoded
}
