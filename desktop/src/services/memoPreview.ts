import type { ContentNode } from "@yumo/core/domain/document.ts";

// Trim only trailing blank space in the read-only preview. Stored content and
// deliberate spacing between paragraphs remain untouched.
export function compactMemoPreview(node: ContentNode): ContentNode {
  const blank = (value: ContentNode): boolean =>
    value.type === "hardBreak" ||
    (value.type === "text" && !value.text?.trim()) ||
    (value.type === "paragraph" && (value.content ?? []).every(blank));
  if (node.type !== "doc") return node;
  const content = [...(node.content ?? [])];
  while (content.length && blank(content[content.length - 1])) content.pop();
  const last = content[content.length - 1];
  if (last?.type === "paragraph") {
    const inline = [...(last.content ?? [])];
    while (inline.length && blank(inline[inline.length - 1])) inline.pop();
    const tail = inline[inline.length - 1];
    if (tail?.type === "text") inline[inline.length - 1] = { ...tail, text: tail.text?.trimEnd() };
    content[content.length - 1] = { ...last, content: inline };
  }
  return { ...node, content };
}
