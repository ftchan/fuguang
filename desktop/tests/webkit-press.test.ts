import { test } from "node:test"
import assert from "node:assert/strict"
import { JSDOM } from "jsdom"
import { installWebKitPressFallback } from "../src/platform/webkitPress"

function fixture(t: import("node:test").TestContext) {
  const { window } = new JSDOM('<button data-react-aria-pressable><span></span></button><button></button>')
  const { document } = window
  const previous = { Element: globalThis.Element, MouseEvent: globalThis.MouseEvent }
  Object.assign(globalThis, { Element: window.Element, MouseEvent: window.MouseEvent })
  const remove = installWebKitPressFallback(window as unknown as Window)
  t.after(() => {
    remove()
    Object.assign(globalThis, previous)
    window.close()
  })
  const target = document.querySelector("span")!
  const clicks: MouseEvent[] = []
  document.addEventListener("click", e => clicks.push(e))
  function fire(type: string, element: Element = target, detail = 1) {
    element.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, detail, shiftKey: true, clientX: 23 }))
  }
  return { fire, target, clicks, remove, plain: document.querySelectorAll("button")[1] }
}

test("WebKit 缺少指针事件时只激活一次，保留内部目标、坐标和修饰键", t => {
  const { fire, target, clicks } = fixture(t)
  for (const type of ["mousedown", "mouseup", "click"]) fire(type)
  assert.deepEqual(clicks.map(e => e.detail), [0])
  assert.equal(clicks[0].target, target)
  assert.equal(clicks[0].clientX, 23)
  assert.equal(clicks[0].shiftKey, true)
})

test("正常指针、键盘、普通按钮、取消、跨目标、禁用及解绑后均保留原点击", t => {
  const { fire, target, clicks, remove, plain } = fixture(t)
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) fire(type)
  fire("click", target, 0)
  fire("mousedown", plain)
  fire("click", plain)
  fire("mousedown")
  fire("pointercancel")
  fire("click")
  fire("mousedown")
  fire("click", plain)
  target.parentElement!.setAttribute("aria-disabled", "true")
  fire("mousedown")
  fire("click")
  target.parentElement!.removeAttribute("aria-disabled")
  remove()
  fire("mousedown")
  fire("click")
  assert.deepEqual(clicks.map(e => e.detail), [1, 0, 1, 1, 1, 1, 1])
})
