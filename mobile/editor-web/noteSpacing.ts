import type { Node } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

function blankLine(node: Node) {
  if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return false;
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i);
    if (child.type.name !== 'hardBreak' && !(child.isText && /^[\s\u200b\ufeff]*$/u.test(child.text!))) return false;
  }
  return true;
}

// Only decorate top-level prose. Keep the actual breaks, block IDs and undo history intact.
export function noteSpacing(activeEditor: () => boolean) {
  return new Plugin({
    props: {
      decorations({ doc, selection }) {
        const active = activeEditor() && selection.empty && selection.$head.depth === 1
          ? selection.$head.before(1) : -1;
        const marks: Decoration[] = [];
        let previous = -1;
        const blanks: { from: number; to: number }[] = [];
        function flush(trailing: boolean) {
          if (!blanks.length) return;
          if (previous >= 0) marks.push(Decoration.node(previous, blanks[0].from, { class: 'before-note-spacer' }));
          blanks.forEach(({ from, to }, index) => {
            const gap = previous >= 0 && !trailing && index === 0;
            marks.push(Decoration.node(from, to, { class: gap ? 'note-spacer' : 'note-spacer note-spacer-zero' }));
          });
          blanks.length = 0;
        }
        doc.forEach((node, pos, index) => {
          const tableExit = index > 0 && doc.child(index - 1).type.name === 'table' &&
            node.type.name === 'paragraph' && node.content.size === 0;
          if (pos !== active && !tableExit && blankLine(node)) {
            blanks.push({ from: pos, to: pos + node.nodeSize });
            return;
          }
          flush(false);
          previous = pos;
        });
        // A completely empty document needs a normal first line for input.
        if (previous < 0) blanks.shift();
        flush(true);
        return DecorationSet.create(doc, marks);
      },
    },
  });
}
