import type { Node } from "@tiptap/pm/model";

// Ignore trailing empty paragraphs and hard breaks without changing the document.
export function memoCaretPosition(doc: Node): number {
  let position = 1;
  doc.descendants((node, start) => {
    if (node.isText) {
      const text = (node.text ?? "").trimEnd();
      if (text) position = start + text.length;
    } else if (node.isAtom && node.type.name !== "hardBreak") {
      position = start + node.nodeSize;
    }
  });
  return Math.min(position, doc.content.size);
}
