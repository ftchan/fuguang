export const MAX_TAG_LENGTH = 12

export type TagDraftResult =
  | { ok: true; candidates: string[]; feedback: "" }
  | { ok: false; reason: "empty" | "duplicate" | "too_long"; candidates: string[]; feedback: string }

export function normalizeTagText(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim()
}

export function parseTagDraft(raw: string, currentTags: readonly string[]): TagDraftResult {
  const parts = raw
    .split(/[,，]/)
    .map(normalizeTagText)
    .filter(Boolean)
  const unique = Array.from(new Set(parts))
  if (!unique.length) return { ok: false, reason: "empty", candidates: [], feedback: "" }
  const tooLong = unique.find((tag) => tag.length > MAX_TAG_LENGTH)
  if (tooLong) {
    return {
      ok: false,
      reason: "too_long",
      candidates: [],
      feedback: `标签最多 ${MAX_TAG_LENGTH} 个字`,
    }
  }
  const fresh = unique.filter((tag) => !currentTags.includes(tag))
  if (!fresh.length) {
    return {
      ok: false,
      reason: "duplicate",
      candidates: [],
      feedback: unique.length === 1 ? `标签「#${unique[0]}」已添加` : "输入的标签均已添加",
    }
  }
  return { ok: true, candidates: fresh, feedback: "" }
}

export function filterTagSuggestions(
  allTags: readonly string[],
  currentTags: readonly string[],
  rawQuery: string,
): string[] {
  const query = normalizeTagText(rawQuery).toLocaleLowerCase()
  return allTags.filter(
    (tag) => !currentTags.includes(tag) && (!query || tag.toLocaleLowerCase().includes(query)),
  )
}
