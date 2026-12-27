import type MindElixir from "mind-elixir"
import type { NodeObj } from "mind-elixir"
import { maxDepth, maxTopics } from "../services/mindMap"

export const mapShortcuts = [
  ["child", "添加子节点", "Tab"],
  ["after", "添加同级（根节点加子节点）", "Enter"],
  ["before", "在上方添加同级", "⇧ Enter"],
  ["parent", "插入父节点", "⌘ Enter"],
  ["edit", "编辑节点文字", "F2"],
  ["delete", "删除分支", "Delete", "Backspace"],
  ["up", "上移分支", "⌥ ArrowUp"],
  ["down", "下移分支", "⌥ ArrowDown"],
  ["undo", "撤销", "⌘ Z"],
  ["redo", "重做", "⌘ ⇧ Z", "⌘ Y"],
  ["apply", "确认导图修改", "⌘ S"],
  ["fold", "折叠或展开分支", "Space"],
  ["fit", "适应窗口", "⌘ 0"],
  ["larger", "放大", "⌘ =", "⌘ ⇧ +", "⌘ +"],
  ["smaller", "缩小", "⌘ -"],
  ["center", "回到中心", "F1"],
] as const
type MapCommand = typeof mapShortcuts[number][0]
const viewCommands = new Set<MapCommand>(["fold", "fit", "larger", "smaller", "center"])
export function mapCommand(e: KeyboardEvent, editing: boolean) {
  if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || (e.ctrlKey && e.metaKey)) return
  const key = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key
  const combo = [e.metaKey || e.ctrlKey ? "⌘" : "", e.altKey ? "⌥" : "", e.shiftKey ? "⇧" : "", key].filter(Boolean).join(" ")
  const match = mapShortcuts.find(([action, , ...keys]) => (editing || viewCommands.has(action)) && keys.some(k => k === combo))
  return match?.[0]
}

export function treeStats(root: NodeObj) {
  let count = 0, depth = 0, folded = false
  function walk(node: NodeObj, level: number) {
    count++
    depth = Math.max(depth, level)
    if (node.expanded === false && node.children?.length) folded = true
    node.children?.forEach(child => walk(child, level + 1))
  }
  walk(root, 1)
  return { count, depth, folded }
}

function navigate(mind: MindElixir, key: string) {
  const node = mind.currentNode?.nodeObj
  if (!node) return mind.selectNode(mind.findEle(mind.nodeData.id))
  let next: NodeObj | undefined
  const horizontal = key === "ArrowLeft" || key === "ArrowRight"
  if (!node.parent) {
    next = node.children?.find(n => !horizontal || (n.direction === 0) === (key === "ArrowLeft"))
  } else if (horizontal) {
    let branch = node
    while (branch.parent?.parent) branch = branch.parent
    if ((branch.direction === 0) === (key === "ArrowLeft")) {
      if (node.expanded === false) mind.expandNode(mind.currentNode!)
      next = node.children?.[0]
    } else next = node.parent
  } else {
    const siblings = node.parent.children!.filter(n => node.parent?.parent || (n.direction === 0) === (node.direction === 0))
    next = siblings[siblings.indexOf(node) + (key === "ArrowUp" ? -1 : 1)]
  }
  if (next) mind.selectNode(mind.findEle(next.id))
}

async function runCommand(mind: MindElixir, command: MapCommand, notify: (msg: string) => void) {
  if (!mind.editable && !viewCommands.has(command)) return
  const current = mind.currentNode
  const node = current?.nodeObj
  if (node && ["child", "after", "before", "parent"].includes(command)) {
    let depth = 1
    for (let p = node.parent; p; p = p.parent) depth++
    if (command === "parent") depth += treeStats(node).depth
    else if (command === "child" || !node.parent) depth++
    if (treeStats(mind.nodeData).count >= maxTopics || depth > maxDepth) return notify("导图最多支持 1,000 个节点、40 层")
  }
  switch (command) {
    case "child": return mind.addChild()
    case "before": case "after": return mind.insertSibling(command)
    case "parent": if (node?.parent) return mind.insertParent(); break
    case "edit": return mind.beginEdit()
    case "delete": return mind.removeNodes(mind.currentNodes.filter(el => el.nodeObj.parent))
    case "up": return mind.moveUpNode()
    case "down": return mind.moveDownNode()
    case "undo": return mind.undo()
    case "redo": return mind.redo()
    case "fold":
      if (current && node?.parent && node.children?.length) mind.expandNode(current)
      break
    case "center": return mind.toCenter()
    case "fit": return mind.scaleFit()
    case "larger": return mind.scale(Math.min(4, mind.scaleVal * 1.25))
    case "smaller": return mind.scale(Math.max(0.02, mind.scaleVal / 1.25))
  }
}

export function executeMapCommand(mind: MindElixir, command: MapCommand, notify: (msg: string) => void) {
  return runCommand(mind, command, notify).catch(error => notify("导图操作失败：" + String(error)))
}

// Capture inside the canvas, before the engine's history listener. Leave text
// editing, composition, native clipboard commands and the dialog's Escape alone.
export function bindMapKeys(mind: MindElixir, apply: () => void, notify: (msg: string) => void) {
  const container = mind.container
  function keydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return
    const command = mapCommand(e, mind.editable)
    const text = (e.target as HTMLElement).isContentEditable
    if (text && command !== "apply") return
    if (command === "child" && !mind.currentNode) return
    const arrow = /^Arrow(Left|Right|Up|Down)$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
    if (!command && !arrow) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (arrow) return navigate(mind, e.key)
    if (e.repeat && command !== "larger" && command !== "smaller") return
    if (command === "apply") apply()
    else if (command) void executeMapCommand(mind, command, notify)
  }
  container.addEventListener("keydown", keydown, true)
  return () => container.removeEventListener("keydown", keydown, true)
}
