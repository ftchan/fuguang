import type { ContentNode } from "@yumo/core/domain/document.ts"

// Lake stores zlib bytes as individual Latin-1 code points inside a JSON string.
async function unpack(sheet: string): Promise<unknown> {
  if (!sheet || /[^\x00-\xff]/.test(sheet)) throw new Error()
  const bytes = Uint8Array.from(sheet, c => c.charCodeAt(0))
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let size = 0, json = ""
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 32 * 1024 * 1024) throw new Error("表格解压后超过 32 MB")
      json += decoder.decode(value, { stream: true })
    }
    return JSON.parse(json + decoder.decode())
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function paragraph(value: string): ContentNode {
  const content: ContentNode[] = []
  for (const [index, line] of value.split(/\r\n?|\n/).entries()) {
    if (index) content.push({ type: "hardBreak" })
    if (line) content.push({ type: "text", text: line })
  }
  return { type: "paragraph", content }
}

function coordinate(key: string) {
  if (!/^(0|[1-9]\d*)$/.test(key) || !Number.isSafeInteger(Number(key))) throw new Error()
  return Number(key)
}

export async function lakeSheet(body: string, title: string): Promise<ContentNode> {
  try {
    const workbook = JSON.parse(body)
    const sheets = await unpack(workbook.sheet)
    if (!Array.isArray(sheets) || !sheets.length) throw new Error()
    const content: ContentNode[] = []
    let remaining = 100_000
    for (const [index, sheet] of sheets.entries()) {
      const name = String(sheet.name || `工作表 ${index + 1}`)
      content.push({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: name }] })
      // Preserve gaps within the used range, ignoring trailing style-only rows.
      let height = 0, width = 0
      const data: Record<string, Record<string, { v?: unknown; f?: unknown }>> = sheet.data
      for (const [row, cells] of Object.entries(data)) {
        for (const [col, cell] of Object.entries(cells)) {
          const value = cell?.v ?? cell?.f
          if (value == null || value === "") continue
          if (!["string", "number", "boolean"].includes(typeof value))
            throw new Error("包含不支持的单元格类型")
          height = Math.max(height, coordinate(row) + 1)
          width = Math.max(width, coordinate(col) + 1)
        }
      }
      if (!height) continue
      remaining -= height * width
      if (remaining < 0) throw new Error("有效区域超过 10 万个单元格")
      content.push({
        type: "table",
        content: Array.from({ length: height }, (_, row) => ({
          type: "tableRow",
          content: Array.from({ length: width }, (_, col) => {
            const cell = data[row]?.[col]
            return { type: "tableCell", content: [paragraph(String(cell?.v ?? cell?.f ?? ""))] }
          }),
        })),
      })
    }
    return { type: "doc", content }
  } catch (error) {
    const reason = error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message)
      ? error.message : "无法读取工作表数据"
    throw new Error(`语雀表格「${title}」解析失败：${reason}`)
  }
}
