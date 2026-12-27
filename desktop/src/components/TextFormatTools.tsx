import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { ColorArea, ColorField, ColorPicker, ColorSlider, ColorSwatch, Input, ListBox, Popover, type ColorValue } from '@heroui/react'
import { Action, Icon } from './Design'
import { applyTextFormat, colorForPicker, type TextFormat } from './textFormat'

const paletteColumns = 10
const grays = ['黑色', '炭灰', '深灰', '中灰', '浅灰', '银灰', '雾灰', '珍珠灰', '灰白', '白色']
const hues = ['红', '橙', '琥珀', '黄', '绿', '青', '蓝', '靛蓝', '紫', '粉']
const tones = ['标准', '极浅', '浅', '中', '深', '极深']
const palette = [
  ['#000000', '#242424', '#52525b', '#71717a', '#a1a1aa', '#d4d4d8', '#e4e4e7', '#f4f4f5', '#fafafa', '#ffffff'],
  ['#e0243c', '#ef7410', '#e8a300', '#ffdf25', '#73b800', '#16b9c4', '#0485f7', '#3046d9', '#6219dc', '#d02888'],
  ['#fbe2e5', '#fce8d7', '#faf0ce', '#fef8cb', '#e8f6d1', '#cff4f5', '#dbeafe', '#e0e5fd', '#ebe1fa', '#faddf0'],
  ['#fecaca', '#fed7aa', '#f7d784', '#fef08a', '#bbf7d0', '#85e0e3', '#bfdbfe', '#a5b4fc', '#ddd6fe', '#fbcfe8'],
  ['#e5484d', '#f28e37', '#f2b825', '#e8c500', '#90d20b', '#00abb6', '#2c8bf0', '#4559d8', '#8042e7', '#ea459b'],
  ['#ad1730', '#bf5900', '#ca8a04', '#9a8100', '#16a34a', '#08727b', '#0b66c5', '#2336b4', '#4816ad', '#a51164'],
  ['#6d0015', '#662d00', '#634500', '#605500', '#254400', '#003e44', '#002e64', '#101c58', '#27065e', '#55042f'],
].flatMap((row, r) => row.map((color, c) => ({ color, name: r === 0 ? grays[c] : `${tones[r - 1]}${hues[c]}色` })))

function swatchInk(color: string) {
  const linear = [1, 3, 5].map(i => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
  })
  return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722 > .179 ? '#000' : '#fff'
}

const colorChannels = [
  ['red', 'R', '红色通道'], ['green', 'G', '绿色通道'], ['blue', 'B', '蓝色通道'], ['alpha', 'A', '不透明度百分比'],
] as const

function CustomColorPicker({ label, initial, apply }: { label: string; initial: string; apply(value: string): void }) {
  const [color, setColor] = useState<string | ColorValue>(initial)
  const alpha = typeof color === 'string' ? color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1 : color.getChannelValue('alpha')
  const draft = typeof color === 'string' ? color : color.toString(alpha === 1 ? 'hex' : 'hexa').toLowerCase()
  return <ColorPicker className="format-more-colors" value={color} onChange={setColor}>
    <ColorPicker.Trigger className="format-more-trigger">
      <span className="format-color-chip format-spectrum" aria-hidden="true" />更多颜色<span className="format-chevron" aria-hidden="true" />
    </ColorPicker.Trigger>
    <ColorPicker.Popover className="format-color-picker-popover" placement="right bottom" offset={34}>
      <Popover.Dialog aria-label={`自定义${label}`}>
        <ColorArea className="format-color-area" aria-label="饱和度与明度" colorSpace="hsb" xChannel="saturation" yChannel="brightness"><ColorArea.Thumb /></ColorArea>
        <div className="format-color-adjustments">
          <div className="format-color-sliders">
            <ColorSlider aria-label="色相" colorSpace="hsb" channel="hue"><ColorSlider.Track><ColorSlider.Thumb /></ColorSlider.Track></ColorSlider>
            <ColorSlider aria-label="不透明度" channel="alpha"><ColorSlider.Track><ColorSlider.Thumb /></ColorSlider.Track></ColorSlider>
          </div>
          <ColorSwatch className="format-color-preview" aria-label="当前颜色预览" shape="circle" />
        </div>
        <div className="format-color-fields">
          <ColorField aria-label="HEX 色值" onChange={value => { if (value) setColor(value.withChannelValue('alpha', alpha)) }}>
            <Input spellCheck={false} /><span aria-hidden="true">HEX</span>
          </ColorField>
          {colorChannels.map(([channel, symbol, name]) => <ColorField key={channel} colorSpace="rgb" channel={channel} aria-label={name}>
            <Input /><span aria-hidden="true">{symbol}</span>
          </ColorField>)}
        </div>
        <Action className="format-color-apply" onClick={() => apply(draft)}>应用颜色</Action>
      </Popover.Dialog>
    </ColorPicker.Popover>
  </ColorPicker>
}

function ColorPalette({ label, selected, highlight, apply }: { label: string; selected: string; highlight: boolean; apply(value: string): void }) {
  const current = colorForPicker(selected)
  const [focusIndex, setFocusIndex] = useState(() => Math.max(0, palette.findIndex(({ color }) => color === current)))
  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (!(event.target instanceof HTMLButtonElement)) return
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -paletteColumns, ArrowDown: paletteColumns }[event.key]
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? palette.length - 1 : offset === undefined ? null
      : Math.max(0, Math.min(palette.length - 1, focusIndex + offset))
    if (next === null) return
    event.preventDefault()
    event.currentTarget.querySelectorAll('button')[next]?.focus()
  }
  return <>
    <Action className="format-color-default" aria-pressed={!selected} onClick={() => apply('')}>
      <span className={`format-color-chip ${highlight ? 'format-transparent' : 'format-ink'}`} aria-hidden="true" />
      {highlight ? '无背景色' : '默认文字颜色'}
    </Action>
    <div className="format-swatches" role="group" aria-label={`${label}预设`} onKeyDown={moveFocus}>
      {palette.map(({ name, color }, index) => <Action key={color} label={`${name} ${color}`} title={`${name} ${color}`}
        tabIndex={focusIndex === index ? 0 : -1} aria-pressed={current === color} onFocus={() => setFocusIndex(index)} onClick={() => apply(color)}>
        <span className="format-color-chip" style={{ background: color, color: swatchInk(color) }} aria-hidden="true" />
      </Action>)}
    </div>
    <CustomColorPicker label={label} initial={current || (highlight ? '#fef08a' : '#262626')} apply={apply} />
  </>
}

const sizePresets = [12, 13, 14, 15, 16, 19, 22, 24, 29, 32, 40, 48]

function FontSizeList({ current, apply, close }: { current: number; apply(value: string): void; close(): void }) {
  const sizes = sizePresets.includes(current) ? sizePresets : [...sizePresets, current].sort((a, b) => a - b)
  return <>
    <ListBox className="font-size-options" aria-label="预设字号" selectionMode="single" selectionBehavior="toggle"
      selectedKeys={[String(current)]} escapeKeyBehavior="none" autoFocus
      onSelectionChange={keys => {
        const value = keys === 'all' ? undefined : keys.values().next().value
        if (value === undefined) close()
        else apply(String(value))
      }}>
      {sizes.map(value => <ListBox.Item key={value} id={String(value)} textValue={`${value}px`}>
        {({ isSelected }) => <><span className="font-size-check" aria-hidden="true">{isSelected && <Icon name="check" size={16} />}</span><span>{value}px</span></>}
      </ListBox.Item>)}
    </ListBox>

  </>
}

export function TextFormatTools({ editor, defaultSize, notify }: { editor: Editor; defaultSize: number; notify(message: string): void }) {
  const state = useEditorState({ editor, selector: ({ editor }) => ({
    color: editor.getAttributes('textStyle').color || '',
    highlight: editor.getAttributes('highlight').color || '',
    size: editor.getAttributes('textStyle').fontSize || '',
  }) })
  const [open, setOpen] = useState<TextFormat | null>(null)
  const close = () => {
    setOpen(null)
    requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus() })
  }
  const apply = (kind: TextFormat, value: string) => {
    try {
      if (applyTextFormat(editor, kind, value)) close()
    } catch (error) { notify(error instanceof Error ? error.message : String(error)) }
  }
  return <div className="tool-group text-format-tools">
    {(['fontSize', 'color', 'highlight'] as const).map(kind => {
      const label = kind === 'fontSize' ? '字号' : kind === 'color' ? '字体颜色' : '字体背景色'
      const selected = kind === 'color' ? state.color : state.highlight
      const currentSize = parseFloat(state.size) || defaultSize
      const chipColor = kind === 'highlight' ? colorForPicker(selected) : ''
      const highlightInk = !selected ? '#18181b' : chipColor && (chipColor.length === 7 || Number.parseInt(chipColor.slice(7), 16) >= 192) ? swatchInk(chipColor) : 'var(--color-ink)'
      return <Popover key={kind} isOpen={open === kind} onOpenChange={value => { setOpen(current => value ? kind : current === kind ? null : current) }}>
        <Action label={kind === 'fontSize' ? `${label}：${currentSize}px` : label} title={label} className={`tool-button format-trigger ${kind === 'fontSize' ? 'font-size-trigger' : ''}`}>
          {kind === 'fontSize' ? <span className="format-size-value">{currentSize}px<span className="format-chevron" aria-hidden="true" /></span>
            : <span className={`format-letter ${kind}`} style={{ '--format-color': selected || (kind === 'color' ? 'currentColor' : '#fef08a'), '--format-letter-ink': highlightInk } as CSSProperties} aria-hidden="true"><Icon name={kind === "color" ? "textColor" : "highlight"} size={16}/></span>}
        </Action>
        <Popover.Content placement="bottom start" className={`text-format-popover ${kind === 'fontSize' ? 'text-size-popover' : 'text-color-popover'}`}>
          <Popover.Dialog aria-label={label}>
            {kind === 'fontSize' ? <FontSizeList key={currentSize} current={currentSize} apply={value => apply(kind, value)} close={close} />
              : <><strong>{label}</strong><ColorPalette key={selected} label={label} selected={selected} highlight={kind === 'highlight'} apply={value => apply(kind, value)} /></>}
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    })}
  </div>
}
