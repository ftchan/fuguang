import test from "node:test"
import assert from "node:assert/strict"
import type MindElixir from "mind-elixir"
import { JSDOM } from "jsdom"
import { bindMapKeys, mapCommand } from "../src/components/mindMapKeys"

const { window } = new JSDOM("<!doctype html>")
const key = (key: string, opts: KeyboardEventInit = {}) =>
  new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts })

test("mind map shortcuts distinguish editing, viewing, modifiers and composition", () => {
  for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
    assert.equal(mapCommand(key("Enter", modifier), true), "parent")
    assert.equal(mapCommand(key("Enter", modifier), false), undefined)
    assert.equal(mapCommand(key("Z", { ...modifier, shiftKey: true }), true), "redo")
    assert.equal(mapCommand(key("z", modifier), true), "undo")
    assert.equal(mapCommand(key("0", modifier), false), "fit")
    assert.equal(mapCommand(key("+", { ...modifier, shiftKey: true }), false), "larger")
    assert.equal(mapCommand(key("s", modifier), false), undefined)
  }
  assert.equal(mapCommand(key("Enter", { shiftKey: true }), true), "before")
  assert.equal(mapCommand(key("ArrowDown", { altKey: true }), true), "down")
  assert.equal(mapCommand(key(" "), false), "fold")
  assert.equal(mapCommand(key("Tab", { shiftKey: true }), true), undefined)
  assert.equal(mapCommand(key("Enter", { isComposing: true }), true), undefined)
  assert.equal(mapCommand(key("Enter", { keyCode: 229 }), true), undefined)
  assert.equal(mapCommand(key("Delete"), false), undefined)
})

test("canvas handles commands once, preserves text editing and removes its listeners", () => {
  const container = window.document.createElement("div")
  const input = container.appendChild(window.document.createElement("div"))
  Object.defineProperty(input, "isContentEditable", { value: true })
  const commands: string[] = []
  const mind = { container, editable: true, currentNodes: [], currentNode: { nodeObj: { id: "r" } },
    nodeData: { id: "r" }, addChild: () => commands.push("child"), undo: () => commands.push("undo") }
  const dispose = bindMapKeys(mind as unknown as MindElixir, () => commands.push("save"), assert.fail)
  container.addEventListener("keydown", () => commands.push("bubble"))
  assert.equal(container.dispatchEvent(key("Tab")), false)
  container.dispatchEvent(key("Tab", { repeat: true }))
  container.dispatchEvent(key("z", { metaKey: true }))
  assert.equal(input.dispatchEvent(key("Enter")), true)
  assert.equal(input.dispatchEvent(key("Backspace")), true)
  assert.equal(input.dispatchEvent(key("s", { ctrlKey: true })), false)
  dispose()
  assert.equal(container.dispatchEvent(key("Tab")), true)
  assert.deepEqual(commands, ["child", "undo", "bubble", "bubble", "save", "bubble"])
})

test("limits apply to the entire subtree when inserting a parent, and root deletion is blocked", async () => {
  const { executeMapCommand } = await import("../src/components/mindMapKeys")
  const { maxDepth } = await import("../src/services/mindMap")
  const root = { id: "0", topic: "根" }
  let leaf: import("mind-elixir").NodeObj = root
  for (let i = 1; i < maxDepth; i++) {
    leaf.children = [{ id: String(i), topic: "分支", parent: leaf }]
    leaf = leaf.children[0]
  }
  const warnings: string[] = []
  const notify = (msg: string) => { warnings.push(msg) }
  const engine = { editable: true, nodeData: root, currentNode: { nodeObj: leaf },
    currentNodes: [{ nodeObj: root }], removeNodes: (nodes: unknown[]) => assert.deepEqual(nodes, []) }
  const mind = engine as unknown as MindElixir
  await executeMapCommand(mind, "child", notify)
  engine.currentNode.nodeObj = leaf.parent!
  await executeMapCommand(mind, "parent", notify)
  engine.currentNode.nodeObj = root
  await executeMapCommand(mind, "delete", notify)
  assert.equal(warnings.length, 2)
  warnings.forEach(message => assert.match(message, /40 层/))
})
