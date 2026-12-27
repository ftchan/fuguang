export const shortcuts = [
  { action: "note", label: "新建笔记", keys: "⌘ N" },
  { action: "memo", label: "新建小记", keys: "⌘ ⇧ N" },
  { action: "search", label: "搜索（笔记正文编辑时为链接）", keys: "⌘ K" },
  { action: "sidebar", label: "展开或收起侧边栏", keys: "⌘ \\" },
  { action: "preferences", label: "偏好设置", keys: "⌘ ," },
  { action: "help", label: "快捷键帮助", keys: "⌘ /" },
  { action: "next", label: "下一个标签页", keys: "Ctrl Tab" },
  { action: "previous", label: "上一个标签页", keys: "Ctrl ⇧ Tab" },
  { action: "close", label: "关闭当前标签页（仅剩主页时关闭窗口）", keys: "⌘ W" },
  { action: "save", label: "保存草稿", keys: "⌘ S" },
  { action: "publish", label: "发布笔记或小记", keys: "⌘ Enter" },
] as const

export function shortcutLabel(keys: string, mac = /Mac/.test(globalThis.navigator?.platform ?? "")) {
  return mac ? keys : keys.replace("⌘", "Ctrl").replace("⇧", "Shift").replace("⌥", "Alt").replace(/ /g, "+")
}

export function shortcutAction(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey || e.metaKey === e.ctrlKey) return
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key
  if (key === "Tab" && !e.ctrlKey) return
  const keys = (key === "Tab" ? "Ctrl " : "⌘ ") + (e.shiftKey ? "⇧ " : "") + key
  return shortcuts.find(item => item.keys === keys)?.action
}

// Handle these before ProseMirror maps Mod-Enter to a hard break.
export function editorShortcut(e: KeyboardEvent, save: () => void, publish: () => void) {
  const action = shortcutAction(e)
  if (action !== "save" && action !== "publish") return
  e.preventDefault()
  e.stopPropagation()
  if (!e.repeat) (action === "save" ? save : publish)()
}
