import { Icon } from "./Icon"
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Dropdown, Header } from '@heroui/react'

import { codeThemes } from './editorCodeThemes'

/** A library popover anchored to the non-React NodeView control. */
function openCodeMenu(anchor: HTMLButtonElement, options: readonly (readonly [string, string])[], selected: string, onSelect: (value: string) => void, onClose: () => void, themes = false) {
  const host = anchor.ownerDocument.createElement('div')
  host.contentEditable = 'false'
  anchor.ownerDocument.body.append(host)
  const root = createRoot(host)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    onClose()
    queueMicrotask(() => { root.unmount(); host.remove(); if (anchor.isConnected) anchor.focus({ preventScroll: true }) })
  }
  root.render(<Dropdown.Popover isOpen triggerRef={{ current: anchor }} placement="bottom end" className="dropdown__popover editor-code-language-popover" onOpenChange={open => { if (!open) close() }}>
    <Dropdown.Menu aria-label={themes ? "选择代码主题" : "选择代码语言"} className="dropdown__menu" autoFocus="first" selectionMode="single" selectedKeys={[selected]} onAction={key => { onSelect(String(key)); close() }}>
      {themes ? (['light', 'dark'] as const).map(mode => <Dropdown.Section key={mode}>
        <Header className="editor-code-menu-heading">{mode === 'light' ? '浅色主题' : '深色主题'}</Header>
        {codeThemes.filter(theme => theme.mode === mode).map(theme => <Dropdown.Item key={theme.id} id={theme.id} textValue={theme.name}><span className="editor-code-language-option">{theme.name}</span><Dropdown.ItemIndicator>{({isSelected}) => isSelected ? <Icon name="check" size={15}/> : null}</Dropdown.ItemIndicator></Dropdown.Item>)}
      </Dropdown.Section>) : options.map(([value, label]) => <Dropdown.Item key={value} id={value} textValue={label}><span className="editor-code-language-option">{label}</span><Dropdown.ItemIndicator>{({isSelected}) => isSelected ? <Icon name="check" size={15}/> : null}</Dropdown.ItemIndicator></Dropdown.Item>)}
    </Dropdown.Menu>
  </Dropdown.Popover>)
  return close
}

export function openCodeLanguageMenu(anchor: HTMLButtonElement, options: readonly (readonly [string, string])[], selected: string, onSelect: (value: string) => void, onClose: () => void) {
  return openCodeMenu(anchor, options, selected, onSelect, onClose)
}
export function openCodeThemeMenu(anchor: HTMLButtonElement, selected: string, onSelect: (value: string) => void, onClose: () => void) {
  return openCodeMenu(anchor, [], selected, onSelect, onClose, true)
}
