import type { Screen, SettingId } from "../components/Design"

export type WorkspaceTab = {
  id: string
  screen: Screen
  libraryId?: string | null
  documentId?: string | null
  editing?: boolean
  setting?: SettingId
  title?: string
  origin?: string
  pinned?: boolean
}
export type WorkspaceState = { tabs: WorkspaceTab[]; active: string }
export type CloseScope = "current" | "left" | "right" | "others"

export function tabsToClose({ tabs }: WorkspaceState, id: string, scope: CloseScope = "current") {
  const index = tabs.findIndex(tab => tab.id === id)
  if (index < 0) return []
  return tabs.filter((tab, i) => {
    if (tab.id === "home") return false
    switch (scope) {
      case "current": return i === index
      case "left": return i < index
      case "right": return i > index
      case "others": return i !== index
    }
  }).map(tab => tab.id)
}

export type TabAction =
  | { type: "open"; tab: WorkspaceTab; refresh?: boolean }
  | { type: "select"; id: string }
  | { type: "togglePin"; id: string }
  | { type: "move"; id: string; target: string }
  | { type: "close"; id: string; scope?: CloseScope }
  | { type: "update"; id: string; patch: Partial<Omit<WorkspaceTab,"id">> }
  | { type: "remove"; ids: string[] }
  | { type: "reconcile"; ids: string[]; rows: { id: string; title: string; libraryId: string | null }[] }

export function startWorkspace(screen: Screen = "home"): WorkspaceState {
  return { tabs: [{ id: screen, screen }], active: screen }
}

export function closeShortcutTarget({ tabs, active }: WorkspaceState, mac: boolean) {
  if (active !== "home") return "tab"
  if (tabs.length !== 1) return undefined
  return mac ? "hide" : "window"
}

export function canCloseTab(state: WorkspaceState, id: string) {
  return id !== "home" && state.tabs.some(tab => tab.id === id)
}

export function workspaceReducer(state: WorkspaceState, action: TabAction): WorkspaceState {
  const { tabs, active } = state
  switch (action.type) {
    case "select":
      return tabs.some(t => t.id === action.id) ? { tabs, active: action.id } : state
    case "togglePin": {
      const tab = tabs.find(t => t.id === action.id)
      if (!tab || tab.id === "home") return state
      const next = tabs.filter(t => t !== tab)
      const index = tab.pinned
        ? next.filter(t => t.id === "home" || t.pinned).length
        : next[0]?.id === "home" ? 1 : 0
      next.splice(index, 0, { ...tab, pinned: !tab.pinned })
      return { tabs: next, active }
    }
    case "move": {
      const from = tabs.findIndex(t => t.id === action.id)
      const to = tabs.findIndex(t => t.id === action.target)
      if (from < 0 || to < 0 || from === to || action.id === "home" || action.target === "home") return state
      if (!!tabs[from].pinned !== !!tabs[to].pinned) return state
      const next = tabs.slice()
      next.splice(from, 1)
      next.splice(to, 0, tabs[from])
      return { tabs: next, active }
    }
    case "update":
      return { active, tabs: tabs.map(t => t.id === action.id ? { ...t, ...action.patch } : t) }
    case "open": {
      const next = action.tab
      if (!tabs.some(t => t.id === next.id)) {
        return { tabs: next.id === "home" ? [next, ...tabs] : [...tabs, next], active: next.id }
      }
      const result = action.refresh ? tabs.map(t => t.id === next.id ? { ...t, ...next } : t) : tabs
      return { tabs: result, active: next.id }
    }
    case "reconcile": {
      const requested = new Set(action.ids)
      const rows = new Map(action.rows.map(row => [row.id, row]))
      const removed: string[] = []
      let updated = false
      const next = tabs.map(tab => {
        if (!tab.documentId || !requested.has(tab.documentId)) return tab
        const row = rows.get(tab.documentId)
        if (!row) {
          removed.push(tab.id)
          return tab
        }
        const title = tab.editing && tab.id === active ? tab.title : row.title
        // Conversion on another device changes which view owns this document.
        const screen: Screen = row.libraryId === null ? (tab.editing ? "compose" : "article") : "library"
        if (title === tab.title && row.libraryId === tab.libraryId && screen === tab.screen) return tab
        updated = true
        return { ...tab, title, screen, libraryId: row.libraryId }
      })
      if (removed.length) return workspaceReducer({ active, tabs: next }, { type: "remove", ids: removed })
      return updated ? { active, tabs: next } : state
    }
    case "close":
    case "remove": {
      const ids = new Set(action.type === "close" ? tabsToClose(state, action.id, action.scope) : action.ids)
      ids.delete("home")
      if (!ids.size) return state
      const remaining = tabs.filter(t => !ids.has(t.id))
      if (!remaining.length) return startWorkspace()
      if (!ids.has(active)) return { tabs: remaining, active }
      if (action.type === "close" && !ids.has(action.id)) return { tabs: remaining, active: action.id }
      const index = tabs.findIndex(t => t.id === active)
      const neighbor = tabs.slice(index + 1).find(t => !ids.has(t.id)) ?? remaining[remaining.length - 1]
      return { tabs: remaining, active: neighbor.id }
    }
  }
}
