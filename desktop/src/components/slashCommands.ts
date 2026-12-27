import type { EditorState } from "@tiptap/pm/state"

export function slashQuery(state: EditorState, start?: number) {
  const { empty, $from } = state.selection
  const { parent, parentOffset } = $from
  if (!empty || !parent.isTextblock || parent.type.spec.code ||
      $from.marks().some(mark => ["code", "link"].includes(mark.type.name))) return
  const from = start ?? $from.pos - 1
  const offset = from - $from.start()
  if (offset < 0 || from >= $from.pos || $from.pos - from > 32) return
  const prefix = parent.textBetween(Math.max(0, offset - 1), offset, "", "\ufffc")
  if (/[\w.:/／@-]/.test(prefix)) return
  const text = parent.textBetween(offset, parentOffset, "", "\ufffc")
  if (/^[/／][\p{L}\p{N}\p{M}]*$/u.test(text)) return { from, to: $from.pos, query: text.slice(1) }
}

const aliases: Record<string, string> = {
  textColor: "text paragraph 段落", bullets: "bullet list", numbers: "ordered list",
  todo: "task list checkbox 任务 清单", quote: "blockquote", divider: "hr 分隔线",
  mindMap: "导图", attachment: "file 文件", fold: "toggle 折叠块", math: "inline formula",
  formula: "math", code: "代码块", callout: "提示块", strike: "strikethrough",
}

export function matchesSlash(query: string, title: string, label: string, icon: string) {
  const heading = /^h[1-6]$/.test(icon) ? "标题 heading " + "一二三四五六"[Number(icon[1])-1] + "级标题" : ""
  return [label, icon, aliases[icon], heading, title === "高亮块" || title === "分栏" ? title : ""]
    .some(value => value?.toLowerCase().includes(query.toLowerCase()))
}
