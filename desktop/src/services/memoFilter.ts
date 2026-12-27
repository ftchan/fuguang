export interface MemoFilterState {
  archived: boolean
  tags: string[]
}

export interface MemoTagSummary {
  tag: string
  count: number
}

export function toggleFilterTag(tags: readonly string[], tag: string): string[] {
  return tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag]
}

export function sortAndFilterMemoTags(
  allTags: readonly MemoTagSummary[],
  selectedTags: readonly string[],
  rawQuery: string,
): MemoTagSummary[] {
  const map = new Map<string, number>()
  for (const item of allTags) map.set(item.tag, item.count)
  for (const selected of selectedTags) {
    if (!map.has(selected)) map.set(selected, 0)
  }
  const query = rawQuery.trim().replace(/^#+/, "").trim().toLocaleLowerCase()
  return Array.from(map.entries())
    .map(([tag, count]) => ({ tag, count }))
    .filter((item) => !query || item.tag.toLocaleLowerCase().includes(query))
    .sort((a, b) => {
      const aSel = selectedTags.includes(a.tag) ? 1 : 0
      const bSel = selectedTags.includes(b.tag) ? 1 : 0
      if (aSel !== bSel) return bSel - aSel
      if (a.count !== b.count) return b.count - a.count
      return a.tag.localeCompare(b.tag, "zh-CN")
    })
}

export function hasActiveMemoFilter(state: MemoFilterState, query = ""): boolean {
  return state.archived || state.tags.length > 0 || !!query.trim()
}

export function describeMemoFilter(state: MemoFilterState): string {
  const parts: string[] = []
  if (state.archived) parts.push("已归档")
  if (state.tags.length === 1) parts.push(`#${state.tags[0]}`)
  else if (state.tags.length > 1) parts.push(`#${state.tags[0]} 等 ${state.tags.length} 个标签`)
  return parts.length ? `筛选：${parts.join(" · ")}` : "筛选小记"
}
