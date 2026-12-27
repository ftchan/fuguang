import test from "node:test"
import assert from "node:assert/strict"
import { editorShortcut, shortcutAction, shortcutLabel } from "../src/services/shortcuts"

function key(key: string, overrides: Partial<KeyboardEvent> = {}) {
  return { key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...overrides } as KeyboardEvent
}

test("workspace shortcuts distinguish tabs, notes and memos on both platforms", () => {
  for (const metaKey of [true, false]) {
    const mod = { metaKey, ctrlKey: !metaKey }
    for (const [k, action] of Object.entries({ n: "note", k: "search", w: "close", ",": "preferences", "/": "help", "\\": "sidebar" })) {
      assert.equal(shortcutAction(key(k, mod)), action)
    }
    assert.equal(shortcutAction(key("N", { ...mod, shiftKey: true })), "memo")
    assert.equal(shortcutAction(key("Tab", mod)), metaKey ? undefined : "next")
    assert.equal(shortcutAction(key("Tab", { ...mod, shiftKey: true })), metaKey ? undefined : "previous")
  }
  assert.equal(shortcutLabel("⌘ ⇧ N", false), "Ctrl+Shift+N")
  assert.equal(shortcutLabel("⌘ ⌥ 1", true), "⌘ ⌥ 1")
})

test("leave composition, handled events and unrelated modifier combinations alone", () => {
  for (const flags of [{ isComposing: true }, { keyCode: 229 }, { defaultPrevented: true }, { altKey: true }, { shiftKey: true }, { ctrlKey: true }, { metaKey: false }]) {
    assert.equal(shortcutAction(key("Enter", flags)), undefined)
  }
})

test("save and publish consume the key before editor shortcuts and ignore repeats", () => {
  const calls: string[] = []
  for (const k of ["s", "Enter", "k"]) for (const repeat of [false, true]) {
    editorShortcut(key(k, { repeat, preventDefault: () => calls.push("prevent"), stopPropagation: () => calls.push("stop") }),
      () => calls.push("save"), () => calls.push("publish"))
  }
  assert.deepEqual(calls, ["prevent", "stop", "save", "prevent", "stop", "prevent", "stop", "publish", "prevent", "stop"])
})
