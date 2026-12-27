import { normalizeSearch } from "@yumo/core/domain/document.ts"
import React, { type ReactNode } from "react"

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

// Search offsets refer to normalized text. Keep original spelling even when a
// single displayed character expands into several indexed characters.
function offsets(text: string, normalized: string, limit: number) {
  if (text.length === normalized.length && text === text.normalize("NFKC")) return
  const positions: { start: number; end: number }[] = []
  for (const { segment, index } of graphemes.segment(text)) {
    const size = segment.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").length
    for (let i = 0; i < size; i++) positions.push({ start: index, end: index + segment.length })
    if (positions.length > limit) break
  }
  return positions
}

export function SearchMatch({ text, needle, snippet = false }: {
  text: string
  needle: string
  snippet?: boolean
}) {
  const source = text.replace(/\s+/g, " ").trim()
  const normalized = needle ? normalizeSearch(source) : ""
  const first = needle ? normalized.indexOf(needle) : -1
  const from = snippet ? Math.max(0, first - 10) : 0
  const to = snippet ? from + Math.max(160, needle.length + 20) : normalized.length
  const map = first >= 0 ? offsets(source, normalized, to + needle.length) : undefined
  const position = (i: number) => map ? map[i]?.start ?? source.length : Math.min(i, source.length)
  let cursor = position(from)
  if (cursor && /[\uDC00-\uDFFF]/.test(source[cursor])) cursor--
  const parts: ReactNode[] = cursor ? ["…"] : []
  for (let at = first; at >= 0 && at < to; at = normalized.indexOf(needle, at + needle.length)) {
    const start = position(at)
    const end = map?.[at + needle.length - 1]?.end ?? at + needle.length
    if (start < cursor) continue
    parts.push(source.slice(cursor, start), <mark key={at}>{source.slice(start, end)}</mark>)
    cursor = end
  }
  let end = snippet ? Math.max(cursor, position(to)) : source.length
  if (end < source.length && /[\uDC00-\uDFFF]/.test(source[end])) end++
  parts.push(source.slice(cursor, end), end < source.length ? "…" : "")
  if (!snippet && first > 0) {
    return <><span className="match-prefix">{parts[0]}</span><span className="match-tail">{parts.slice(1)}</span></>
  }
  return <>{parts}</>
}
