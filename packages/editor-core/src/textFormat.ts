import type {} from '@tiptap/extension-text-style'
import type {} from '@tiptap/extension-highlight'
import type {} from '@tiptap/extension-text-align'
import type {} from '@tiptap/starter-kit'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'

type Range = { from: number; to: number }
function formatChain(editor: Editor, range?: Range) {
  const chain = editor.chain().focus(null, { scrollIntoView: false })
  return range && (editor.state.selection.from !== range.from || editor.state.selection.to !== range.to)
    ? chain.setTextSelection(range) : chain
}

export type TextFormat = 'textAlign' | 'color' | 'highlight' | 'fontSize'
export const isTextColor = (value: string) => /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(value)
export const fontSizeError = (value: string) => !/^\d+(\.\d+)?$/.test(value) || Number(value) < 12 || Number(value) > 96 ? '字号请输入 12–96 px' : ''

export function colorForPicker(value: string) {
  if (isTextColor(value)) return value.toLowerCase().replace(/^(#[\da-f]{6})ff$/i, '$1')
  // Copying through HTML can turn a stored hex color into rgb()/rgba().
  const match = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*(\d*\.?\d+))?\s*\)$/i.exec(value)
  if (!match) return ''
  const rgb = match.slice(1, 4).map(Number), alpha = Number(match[4] ?? 1)
  if (rgb.some(channel => channel > 255) || alpha > 1) return ''
  return `#${[...rgb, ...(alpha < 1 ? [Math.round(alpha * 255)] : [])].map(channel => channel.toString(16).padStart(2, '0')).join('')}`
}
export function applyTextFormat(editor: Editor, kind: TextFormat, value: string, range?: Range) {
  if (!editor.isEditable || editor.isDestroyed) return false
  if (editor.view.composing) throw new Error('请先确认当前输入的候选词')
  if (kind === 'fontSize' && value && fontSizeError(value)) throw new Error(fontSizeError(value))
  if ((kind === 'color' || kind === 'highlight') && value && !isTextColor(value)) throw new Error('请输入六位或八位十六进制颜色')
  editor.view.dispatch(closeHistory(editor.state.tr))
  try {
    const chain = formatChain(editor, range)
    const applied = kind === 'textAlign' ? chain.setTextAlign(value).run()
      : kind === 'color' ? (value ? chain.setColor(value) : chain.unsetColor()).run()
      : kind === 'highlight' ? (value ? chain.setHighlight({ color: value }) : chain.unsetHighlight()).run()
      : (value ? chain.setFontSize(`${Number(value)}px`) : chain.unsetFontSize()).run()
    if (!applied) throw new Error('当前位置无法设置文字格式')
    return true
  } finally { editor.view.dispatch(closeHistory(editor.state.tr)) }
}

// Rendering hints only. Composite translucent fills over the light and dark
// paper before choosing the higher-contrast foreground by relative luminance.
export function backgroundInk(color: string | null) {
  if (!color) return {}
  const hex = colorForPicker(/^#[\da-f]{3,4}$/i.test(color)
    ? '#' + [...color.slice(1)].map(c => c + c).join('') : color)
  if (!hex) return {}
  const opacity = parseInt(hex.slice(7) || 'ff', 16) / 255
  if (!opacity) return {}
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  function ink(paper: number) {
    const [r, g, b] = channels.map(channel => {
      const v = (channel * opacity + paper * (1 - opacity)) / 255
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? 'black' : 'white'
  }
  return { 'data-light-ink': ink(255), 'data-dark-ink': ink(25) }
}

export function applyParagraphStyle(editor: Editor, level: 0 | 1 | 2 | 3 | 4 | 5 | 6, range?: Range) {
  if (editor.isDestroyed || !editor.isEditable) return
  if (editor.view.composing) throw new Error('请先确认当前输入的候选词')
  editor.view.dispatch(closeHistory(editor.state.tr))
  try {
    const chain = formatChain(editor, range)
    const applied = level ? chain.setHeading({ level }).run() : chain.setParagraph().run()
    if (!applied) throw new Error('当前位置无法设置段落样式')
  } finally { editor.view.dispatch(closeHistory(editor.state.tr)) }
}
