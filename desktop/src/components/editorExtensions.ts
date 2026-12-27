import { attachmentDetail } from './attachmentCard'
import { mindMapView } from './MindMap'
import { renderBookmark } from './bookmarkCard'
import {richBlocks} from '@yumo/editor-core/richBlocks.ts'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { EditorKeyboard } from './editorKeyboard'
import { EditorCaret } from './editorCaret'
import { EditorBlockBoundary } from './editorBlockBoundary'
import StarterKit from '@tiptap/starter-kit'
import { backgroundInk } from './textFormat'
import { TableKit, TableCell, TableHeader } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TextStyle, Color, FontSize } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import { EditorImage } from './editorImage'
import { EditorCodeBlock } from './editorCodeBlock'
import { EditorTableControls } from './editorTableControls'
import { Extension, wrappingInputRule } from '@tiptap/core'
import { TextAlignment } from '@yumo/editor-core/textAlignment.ts'
import { BlockIdentity } from '@yumo/editor-core/blockIdentity.ts'
import { BlockControls } from '@yumo/editor-core/blockControls.ts'
import { KnowledgeTools, DocumentReference } from '@yumo/editor-core/knowledge.ts'
import { tableParagraphPlugin, ensureTableParagraphs } from '@yumo/editor-core/tableEditing.ts'
import { taskEditorKey } from '@yumo/editor-core/taskKeys.ts'
import { showToast } from '../services/notifications'
function ensureCodeExit(tr: import('@tiptap/pm/state').Transaction) {
  if (tr.doc.lastChild?.type.name === 'codeBlock') tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.paragraph.create())
  return tr
}
const Rules = Extension.create({
  name: "yumoRules",
  priority: 1100,
  addKeyboardShortcuts() {
    return {
      // ProseMirror also infers Backspace from DOM mutations without a keydown.
      Backspace: () => !this.editor.view.composing && taskEditorKey(this.editor.view, "Backspace"),
    }
  },
  addProseMirrorPlugins() {
    return [tableParagraphPlugin(() => this.editor.isEditable), new Plugin({
      appendTransaction: (transactions, _old, state) => {
        if (!this.editor.isEditable || !transactions.some(tr => tr.docChanged)) return null
        const tr = ensureCodeExit(state.tr)
        return tr.docChanged ? tr : null
      },
    })]
  },
  onCreate() {
    if (this.editor.isEditable)
      this.editor.commands.command(({ tr }) => {
        ensureCodeExit(ensureTableParagraphs(tr))
        return true
      })
  },
})
// Accept standard Markdown brackets and common Chinese IME bracket variants.
const MarkdownTaskItem = TaskItem.extend({
  addInputRules() {
    return [wrappingInputRule({
      find: /^\s*(?:[-+*]\s+)?(?:\[([ xX]?)\]|【([ xX]?)】|［([ xX]?)］)\s$/,
      type: this.type,
      getAttributes: match => ({ checked: match.slice(1).some(value => value?.toLowerCase() === "x") }),
    })]
  },
})
export const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, link: { openOnClick: false }, codeBlock: false }),
  EditorCodeBlock,
  TableKit.configure({ table: { resizable: true }, tableCell: false, tableHeader: false }),
  ...[TableCell, TableHeader].map(cell => cell.extend({
    renderHTML(props) {
      return this.parent!({ ...props, HTMLAttributes: { ...props.HTMLAttributes, ...backgroundInk(props.node.attrs.cellColor) } })
    },
  })),
  EditorTableControls,
  TaskList,
  MarkdownTaskItem.configure({ nested: true }),
  TextStyle,
  FontSize,
  Color,
  Highlight.extend({
    renderHTML(props) {
      return this.parent!({ ...props, HTMLAttributes: { ...props.HTMLAttributes, ...backgroundInk(props.mark.attrs.color ?? '#ffff00') } })
    },
  }).configure({ multicolor: true }),
  EditorImage,
  BlockIdentity, TextAlignment, ...richBlocks(true, renderBookmark, mindMapView, attachmentDetail),
  BlockControls.configure({
    followSelection: true,
    onMessage: showToast,
    getToolbarBottom: dom => dom.closest('.compose-page')?.querySelector(':scope > .note-edit-bar')?.getBoundingClientRect().bottom ?? 0,
  }),
  KnowledgeTools.configure({ outlineOpen: true, collapsedOutline: true }),
  DocumentReference("documentLink"),
  DocumentReference("documentEmbed"),
  Rules,
  EditorKeyboard,
  EditorBlockBoundary,
  EditorCaret,
]

// A split at offset zero leaves the caret on the original text, so the
// new blank above it needs its own visibility while editing. Track its
// inner position through heading conversion, ID repair and undo/redo.
const splitLines = new PluginKey<Set<number>>('noteSplitLines')

const VisibleSplitLines = new Plugin({
  key: splitLines,
  state: {
    init: () => new Set<number>(),
    apply(tr, lines) {
      if (!tr.docChanged) return lines
      const next = new Set<number>()
      function keep(pos: number) {
        const $pos = tr.doc.resolve(pos)
        if ($pos.depth === 1 && $pos.parent.type.name === 'paragraph' && !$pos.parent.content.size) next.add(pos)
      }
      for (const pos of lines) {
        const mapped = tr.mapping.mapResult(pos, -1)
        if (!mapped.deletedAcross) keep(mapped.pos)
      }
      tr.steps.forEach((step, i) => {
        if (!(step instanceof ReplaceStep) || step.from !== step.to ||
            step.slice.openStart !== 1 || step.slice.openEnd !== 1 || step.slice.size !== 2) return
        const $from = tr.docs[i].resolve(step.from)
        if ($from.depth === 1 && !$from.parentOffset && ['heading', 'paragraph'].includes($from.parent.type.name)) {
          keep(tr.mapping.slice(i).map(step.from, -1))
        }
      })
      return next
    },
  },
})

// Keep the underlying nodes (including their IDs) for editing, copy and undo.
const NoteSpacers = Extension.create({
  name: 'noteSpacers',
  onBeforeCreate() {
    // Resolve the initial caret before focus and before tab restoration.
    this.editor.once('mount', ({ editor }) => {
      const { doc, selection } = editor.state
      if (!editor.isEditable || !selection.empty || selection.from !== 1) return
      let pos = 0
      for (const node of doc.content.content) {
        if (node.type.name !== 'paragraph' || node.content.size) {
          if (pos && node.content.size && ['heading', 'paragraph'].includes(node.type.name)) {
            editor.commands.setTextSelection(pos + 1)
          }
          break
        }
        pos += node.nodeSize
      }
    })
  },
  addProseMirrorPlugins() {
    const editor = this.editor
    return [VisibleSplitLines, new Plugin({ props: {
      decorations(state) {
        const { doc, selection } = state
        const visible = editor.options.editable ? splitLines.getState(state) : undefined
        const marks: Decoration[] = []
        const active = editor.options.editable && selection.empty ? selection.$head.parent : null
        let previous = ''
        let blanks: { from: number; to: number; empty: boolean }[] = []
        function flush(next: string) {
          if (!blanks.length) return
          const edge = !previous || !next
          const group = previous === next && (next === 'paragraph' || next === 'blockquote')
            && blanks.some(blank => blank.empty)
          blanks.forEach(({ from, to, empty }, index) => {
            const extra = edge || index > 0 ? ' editor-edge-spacer' : group ? ' editor-group-spacer' : ''
            marks.push(Decoration.node(from, to, { class: 'editor-break-spacer' + extra + (empty ? ' editor-empty-spacer' : '') }))
          })
          blanks = []
        }
        doc.forEach((node, pos, index) => {
          const type = node.type.name
          const prose = type === 'paragraph' || type === 'heading'
          // Table exit paragraphs have their own selection and layout rules.
          const exit = type === 'paragraph' && !node.content.size && index > 0 && doc.child(index - 1).type.name === 'table'
          if (prose && !exit && node !== active && !visible?.has(pos + 1)) {
            const blank = node.content.content.every(child => child.type.name === 'hardBreak' ||
              (child.isText && /^[\s\u200b\ufeff]*$/u.test(child.text!)))
            if (blank) {
              blanks.push({ from: pos, to: pos + node.nodeSize, empty: type === 'paragraph' && !node.content.size })
              return
            }
            // Only trim soft breaks at the edges, never breaks inside a sentence.
            const trim = (offset: number) => marks.push(Decoration.node(pos + 1 + offset, pos + 2 + offset, { class: 'editor-edge-break' }))
            for (let i = 0; node.maybeChild(i)?.type.name === 'hardBreak'; i++) trim(i)
            for (let i = 0; node.maybeChild(node.childCount - 1 - i)?.type.name === 'hardBreak'; i++) trim(node.content.size - 1 - i)
          }
          flush(type)
          previous = type
        })
        // An entirely empty note still needs a normal, focusable first line.
        if (previous) flush('')
        return DecorationSet.create(doc, marks)
      },
    } })]
  },
})

export const noteExtensions = [
  ...extensions.map(extension =>
    extension === EditorKeyboard ? EditorKeyboard.configure({ bookmarkPaste: true }) : extension,
  ),
  NoteSpacers,
]
