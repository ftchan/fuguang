import { TextAlign } from '@tiptap/extension-text-align'

// Keep the same paragraph/heading attributes when a note is opened on mobile.
export const TextAlignment = TextAlign.extend({
  addKeyboardShortcuts() { return {} },
}).configure({ types: ['paragraph', 'heading'], alignments: ['left', 'center', 'right', 'justify'] })
