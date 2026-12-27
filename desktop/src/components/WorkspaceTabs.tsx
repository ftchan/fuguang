import { useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTabDrag } from "./useTabDrag"
import { useTabMotion } from "./useTabMotion"
import { Menu, Separator } from "@heroui/react"
import { useEditorPreferences } from "../services/preferences"
import { Icon, type IconName, type Screen, settingTitles } from "./Design"
import { canCloseTab, tabsToClose, type CloseScope, type WorkspaceState, type WorkspaceTab } from "../services/workspaceTabs"

const pages: Record<Screen, [IconName, string]> = {
  home: ["home","开始"], search: ["search","搜索"], memos: ["memoNav","小记"],
  ai: ["ai","AI 对话"], libraries: ["book","全部知识库"], library: ["book","知识库"],
  article: ["memoNav","小记详情"], compose: ["edit","编辑小记"], profile: ["user","我的"],
  setting: ["settings","设置"], account: ["user","个人信息"],
}
const closeOptions = [
  ["current", "关闭当前标签页", "close"],
  ["left", "关闭左侧标签页", "back"],
  ["right", "关闭右侧标签页", "arrow"],
  ["others", "关闭其他标签页", "closeOthers"],
] as const

export function WorkspaceTabs({ state, libraries, select, close, move, togglePin, collapsed, toggleSidebar }: {
  collapsed: boolean
  toggleSidebar(): void
  state: WorkspaceState
  libraries: { id: string | number; title: string }[]
  select(id: string): void
  move(id: string, target: string): void
  togglePin(id: string): void
  close(id: string, scope?: CloseScope): void
}) {
  const doubleClickClose = useEditorPreferences(s => s.value.doubleClickCloseTab)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [menuClosing, setMenuClosing] = useState(false)
  const menuCloseTimer = useRef<number | undefined>(undefined)
  const closeMenu = () => {
    if (!menu) return
    setMenuClosing(true)
    window.clearTimeout(menuCloseTimer.current)
    menuCloseTimer.current = window.setTimeout(() => { setMenu(null); setMenuClosing(false) }, 180)
  }
  const popup = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!menu) return
    if (!popup.current) {
      closeMenu()
      return
    }
    const panel = popup.current
    panel.style.left = Math.max(12, Math.min(menu.x, window.innerWidth - panel.offsetWidth - 12)) + "px"
    panel.style.top = Math.max(12, Math.min(menu.y, window.innerHeight - panel.offsetHeight - 12)) + "px"
    panel.style.transformOrigin = `${menu.x - panel.offsetLeft}px ${menu.y - panel.offsetTop}px`
    const dismiss = () => closeMenu()
    const outside = (e: Event) => {
      if (!popup.current?.contains(e.target as Node)) dismiss()
    }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("focusin", outside)
    window.addEventListener("blur", dismiss)
    window.addEventListener("resize", dismiss)
    return () => {
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("focusin", outside)
      window.removeEventListener("blur", dismiss)
      window.removeEventListener("resize", dismiss)
    }
  }, [menu, state.tabs])
  const strip = useRef<HTMLDivElement>(null)
  const focusNext = useRef(false)
  const { tabs, active } = state
  useTabMotion(strip, tabs)
  const startDrag = useTabDrag(tabs, move)
  const pinnedCount = tabs.filter(t => t.pinned).length
  const menuTab = menu && tabs.find(t => t.id === menu.id)
  const pinLabel = menuTab?.pinned ? "取消置顶" : "置顶"
  const pinTarget = useRef<string | null>(null)
  useLayoutEffect(() => {
    const selected = strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    const list = strip.current
    // Scroll only the strip, never the document or the native title bar.
    const reveal = (tab = selected?.parentElement) => {
      if (!list || !tab) return
      const bounds = list.getBoundingClientRect()
      const item = tab.getBoundingClientRect()
      if (item.left < bounds.left) list.scrollLeft += item.left - bounds.left
      else if (item.right > bounds.right) list.scrollLeft += item.right - bounds.right
    }
    const moved = pinTarget.current && document.getElementById("workspace-tab-" + pinTarget.current)
    pinTarget.current = null
    if (moved) {
      reveal(moved.parentElement)
      moved.focus({ preventScroll: true })
    } else reveal()
    if (focusNext.current) selected?.focus({ preventScroll: true })
    focusNext.current = false
    if (!list) return
    let width = list.clientWidth
    const observer = new ResizeObserver(() => {
      if (list.clientWidth === width) return
      width = list.clientWidth
      reveal()
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [active,tabs.length,pinnedCount])
  const label = (tab: WorkspaceTab) => {
    if (tab.setting) return settingTitles[tab.setting]
    if (tab.documentId && tab.screen === "library") return tab.title || "无标题笔记"
    if (tab.libraryId && tab.screen === "library") return libraries.find(l => l.id === tab.libraryId)?.title || "知识库"
    return pages[tab.screen][1]
  }
  // Number same-name tabs without renaming their underlying documents.
  const seen = new Map<string, number>()
  const toggleLabel = collapsed ? "展开侧边栏" : "收起侧边栏"
  return <div className="workspace-tabs">
    <button type="button" className="workspace-sidebar-toggle" onClick={toggleSidebar}
      aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel}>
      <Icon name="sidebar" size={18} />
    </button>
    <div className="workspace-tab-list" ref={strip} role="tablist" aria-label="工作区标签页"
      onWheel={e => {
        const el = e.currentTarget
        if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
      }}>
      {tabs.map((t,i) => {
        const selected = t.id === active
        const closable = canCloseTab(state, t.id)
        const raw = label(t)
        const count = (seen.get(raw) ?? 0) + 1
        seen.set(raw, count)
        const name = count === 1 ? raw : raw + " (" + count + ")"
        const library = t.documentId && libraries.find(l => l.id === t.libraryId)?.title
        const icon = t.screen === "library" && t.documentId ? "file" : t.screen === "library" && t.libraryId === "inbox" ? "inbox" : pages[t.screen][0]
        const title = [name, library, t.pinned && "已置顶", t.editing && "编辑中"].filter(Boolean).join(" · ")
        return <div key={t.id} className="workspace-tab" data-selected={selected} role="presentation"
          onContextMenu={e => {
            e.preventDefault()
            window.clearTimeout(menuCloseTimer.current)
            setMenuClosing(false)
            setMenu({ id: t.id, x: e.clientX, y: e.clientY })
          }}
          onAuxClick={e => { if (closable && e.button === 1) close(t.id) }}>
          <button type="button" role="tab" id={'workspace-tab-'+t.id} title={title}
            aria-label={title} aria-selected={selected} aria-controls={selected ? "workspace-panel" : undefined}
            onPointerDown={closable ? e => startDrag(e, i) : undefined}
            tabIndex={selected ? 0 : -1} onClick={() => select(t.id)}
            onDoubleClick={e => {
              if (e.button === 0 && doubleClickClose && closable) close(t.id)
            }}
            onKeyDown={e => {
              if (closable && (e.key === "Delete" || e.key === "Backspace")) {
                e.preventDefault(); focusNext.current = true; close(t.id); return
              }
              const target = { ArrowRight: i+1, ArrowLeft: i-1, Home: 0, End: tabs.length-1 }[e.key]
              if (typeof target !== "number") return
              e.preventDefault()
              focusNext.current = true
              select(tabs[(target + tabs.length) % tabs.length].id)
            }}>
            <Icon name={t.pinned ? "pin" : icon} size={16}/><span className="workspace-tab-name">{name}</span>
            {t.editing && <Icon name="edit" size={13}/>}
          </button>
          {closable && <button className="workspace-tab-close" type="button" title="关闭标签页" aria-label={'关闭「'+name+'」'}
            onClick={() => close(t.id)}><Icon name="close" size={13}/></button>}
        </div>
      })}
    </div>
    {menu && menuTab && createPortal(
      <div ref={popup} key={menu.id} className={["dropdown__popover workspace-tab-menu", menuClosing && "is-closing"].filter(Boolean).join(" ")}
        onContextMenu={e => e.preventDefault()}
        onKeyDownCapture={e => {
          if (e.key === "Escape") {
            e.preventDefault()
            closeMenu()
            document.getElementById("workspace-tab-" + menu.id)?.focus({ preventScroll: true })
          }
        }}>
        <Menu className="dropdown__menu" aria-label="标签页操作" autoFocus="first"
          onAction={key => {
            closeMenu()
            if (key === "pin") {
              pinTarget.current = menu.id
              togglePin(menu.id)
              return
            }
            focusNext.current = true
            close(menu.id, key as CloseScope)
          }}>
          {menuTab.id !== "home" && <Menu.Item id="pin" textValue={pinLabel}>
            <Icon name="pin" size={16}/>{pinLabel}
          </Menu.Item>}
          {menuTab.id !== "home" && <Separator/>}
          {closeOptions.map(([scope, label, icon]) =>
            <Menu.Item key={scope} id={scope} textValue={label} isDisabled={!tabsToClose(state, menu.id, scope).length}>
              <Icon name={icon} size={16}/>{label}
            </Menu.Item>)}
        </Menu>
      </div>, document.body)}
  </div>
}
