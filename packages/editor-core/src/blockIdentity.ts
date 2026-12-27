import { Extension } from '@tiptap/core';
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Mapping, type ReplaceAroundStep } from '@tiptap/pm/transform';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';

/** Secure UUID v4 also works in WebViews without crypto.randomUUID. */
export function createBlockId(): string {
  const crypto = globalThis.crypto;
  if (!crypto?.getRandomValues) throw new Error('当前编辑环境不支持安全生成内容块 ID');
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const hasIdentity = (node: ProseMirrorNode) => !node.isText && Object.prototype.hasOwnProperty.call(node.attrs, 'id');
const validId = (id: unknown): id is string => typeof id === 'string' && id.trim().length > 0;

/** Preserve the first occurrence, including the leading half of a split. */
function repairBlockIds(state: EditorState, transactions: readonly Transaction[] = []) {
  const tr = state.tr;
  // ProseMirror can drop attrs when changing the leading half of a heading
  // split into a paragraph. Recover identity only for structural textblock
  // conversions, never for arbitrary content replacement or clipboard input.
  transactions.forEach((transaction, transactionIndex) => {
    transaction.steps.forEach((rawStep, stepIndex) => {
      // Mobile bundles may expose a different constructor identity.
      if (rawStep.toJSON().stepType !== 'replaceAround') return;
      const step = rawStep as ReplaceAroundStep;
      if (!rawStep.toJSON().structure) return;
      const oldNode = transaction.docs[stepIndex].nodeAt(step.from);
      const replacement = step.slice.content.firstChild;
      if (!oldNode?.isTextblock || !replacement?.isTextblock ||
          step.gapFrom !== step.from + 1 || step.gapTo !== step.to - 1 ||
          !validId(oldNode.attrs.id)) return;
      const mapping = new Mapping();
      transaction.mapping.maps.slice(stepIndex + 1).forEach(map => mapping.appendMap(map));
      transactions.slice(transactionIndex + 1).forEach(next => mapping.appendMapping(next.mapping));
      const mapped = mapping.mapResult(step.from, 1);
      if (mapped.deleted) return;
      const node = tr.doc.nodeAt(mapped.pos);
      if (node?.isTextblock && hasIdentity(node) && !validId(node.attrs.id)) {
        tr.setNodeMarkup(mapped.pos, undefined, { ...node.attrs, id: oldNode.attrs.id });
      }
    });
  });
  const reserved = new Set<string>();
  tr.doc.descendants(node => { if (hasIdentity(node) && validId(node.attrs.id)) reserved.add(node.attrs.id); });
  const seen = new Set<string>();
  tr.doc.descendants((node, pos) => {
    if (!hasIdentity(node)) return;
    let id: unknown = node.attrs.id;
    if (!validId(id) || seen.has(id)) {
      do { id = createBlockId(); } while (reserved.has(id as string));
      reserved.add(id as string);
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, id });
    }
    seen.add(id as string);
  });
  if (!tr.steps.length) return null;
  return tr.setStoredMarks(state.storedMarks);
}

function withoutIds(fragment: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];
  fragment.forEach(node => {
    nodes.push(node.isText ? node : node.type.create(
      hasIdentity(node) ? { ...node.attrs, id: null } : node.attrs,
      withoutIds(node.content), node.marks,
    ));
  });
  return Fragment.from(nodes);
}

/** One identity owner for both platforms: readers never rewrite content. */
export const BlockIdentity = Extension.create({
  name: 'blockIdentity',
  priority: 10000,
  addGlobalAttributes() {
    // Preserve the previous UniqueID schema, including IDs on hard breaks.
    // Only block nodes are offered as user-operable blocks by blockAddress.ts.
    const types = this.extensions.filter(extension => extension.type === 'node')
      .map(extension => extension.name).filter(name => name !== 'doc' && name !== 'text');
    return [{ types, attributes: { id: {
      default: null,
      keepOnSplit: false,
      parseHTML: element => element.getAttribute('data-id'),
      renderHTML: attributes => validId(attributes.id) ? { 'data-id': attributes.id } : {},
    } } }];
  },
  onCreate() {
    if (!this.editor.isEditable) return;
    const tr = repairBlockIds(this.editor.state);
    // Initial legacy repair is not a user undo step. Later repairs belong to
    // their originating edit so redo restores the exact same identities.
    if (tr) this.editor.view.dispatch(tr.setMeta('addToHistory', false));
  },
  addProseMirrorPlugins() {
    let preserveDropIds = false;
    return [new Plugin({
      key: new PluginKey('blockIdentity'),
      appendTransaction: (transactions, oldState, newState) =>
        this.editor.isEditable && transactions.some(tr => tr.docChanged) && !oldState.doc.eq(newState.doc)
          ? repairBlockIds(newState, transactions) : null,
      props: {
        handleDOMEvents: {
          paste: () => { preserveDropIds = false; return false; },
          drop: (view, event) => {
            let copy: boolean | undefined;
            view.someProp('dragCopies', check => { copy = copy || check(event); });
            const mac = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
            preserveDropIds = !!view.dragging && !(copy ?? (mac ? event.altKey : event.ctrlKey));
            return false;
          },
          dragend: () => { preserveDropIds = false; return false; },
        },
        transformPasted: slice => {
          const preserve = preserveDropIds;
          preserveDropIds = false;
          if (!this.editor.isEditable || preserve) return slice;
          // Covers native paste and programmatic pasteHTML/pasteText alike.
          return new Slice(withoutIds(slice.content), slice.openStart, slice.openEnd);
        },
      },
    })];
  },
});
