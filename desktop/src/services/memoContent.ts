import type { ContentNode } from "@yumo/core/domain/document.ts";

/** Empty formatting, whitespace and blank list items are not publishable content. */
export function hasMemoContent(node: ContentNode): boolean {
  if (node.type === "text" && /[^\s\u200B\uFEFF]/u.test(node.text ?? "")) return true;
  if (node.type === "image" && [node.attrs?.src, node.attrs?.assetId].some(value => typeof value === "string" && value.trim())) return true;
  return node.content?.some(hasMemoContent) ?? false;
}

export function startsMemoDateGroup(current: number, previous?: number): boolean {
  return previous === undefined || new Date(current).toDateString() !== new Date(previous).toDateString();
}
