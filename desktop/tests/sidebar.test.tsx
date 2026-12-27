import { test } from "node:test"
import assert from "node:assert/strict"
import React, { act } from "react"
import { createRoot } from "react-dom/client"
import { JSDOM } from "jsdom"
import { useSidebar } from "../src/components/useSidebar"
import { railAfterDrag } from "../src/services/sidebar"

test("短距离拉出收起的侧栏，展开态拖拽不再自动收起", () => {
  assert.equal(railAfterDrag(true, 64), 64)
  assert.equal(railAfterDrag(true, 112), 220)
  assert.equal(railAfterDrag(false, 176), 220)
  assert.equal(railAfterDrag(false, 177), 220)
  assert.equal(railAfterDrag(true, 270.7), 271)
  assert.equal(railAfterDrag(false, 400), 360)
})

test("句柄只开合，边缘点击无效，拖动松手才保存宽度", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://localhost/" })
  const { window } = dom
  const { document, localStorage } = window
  Object.assign(globalThis, { window, document, localStorage, getComputedStyle: window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true })
  localStorage.setItem("shiye-rail", "collapsed")
  localStorage.setItem("shiye-rail-width", "296")
  const root = createRoot(document.getElementById("root")!)
  function Fixture() {
    const { divider, toggle } = useSidebar()
    return <><button onClick={toggle} /><div {...divider} /></>
  }
  try {
    await act(() => root.render(<Fixture />))
    const edge = document.querySelector<HTMLElement>('[role="separator"]')!
    const button = document.querySelector("button")!
    edge.setPointerCapture = () => {}
    const pointer = (type: string, clientX: number) => act(() => {
      edge.dispatchEvent(new window.MouseEvent(type, { bubbles: true, clientX }))
    })
    const width = () => document.documentElement.style.getPropertyValue("--rail")
    assert.equal(width(), "64px")
    const openWidth = () => document.documentElement.style.getPropertyValue("--rail-open-width")
    assert.equal(openWidth(), "296px")
    assert.equal(edge.dataset.pointerFocus, undefined)
    await pointer("pointerdown", 64)
    await pointer("pointerup", 66)
    await act(() => edge.click())
    assert.equal(width(), "64px")
    await act(() => button.click())
    assert.equal(width(), "296px")
    assert.match(edge.getAttribute("aria-label")!, /调整侧边栏宽度/)
    await pointer("pointerdown", 302)
    await pointer("pointerup", 301)
    assert.equal(width(), "296px")
    await act(() => button.click())
    assert.equal(width(), "64px")
    assert.equal(localStorage.getItem("shiye-rail-width"), "296")
    await act(() => button.click())
    assert.equal(width(), "296px")
    await pointer("pointerdown", 296)
    await pointer("pointermove", 130)
    assert.equal(width(), "220px")
    assert.equal(localStorage.getItem("shiye-rail"), "open")
    await pointer("pointercancel", 130)
    assert.equal(width(), "296px")
    await act(() => { edge.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Home", bubbles: true })) })
    assert.equal(width(), "64px")
    edge.focus()
    await pointer("pointerdown", 64)
    await pointer("pointermove", 251)
    assert.equal(localStorage.getItem("shiye-rail-width"), "296")
    await pointer("pointerup", 251)
    assert.equal(document.activeElement, edge)
    assert.equal(edge.dataset.pointerFocus, "true")
    assert.equal(document.body.classList.contains("resizing-rail"), false)
    assert.equal(width(), "251px")
    assert.equal(openWidth(), "251px")
    assert.equal(localStorage.getItem("shiye-rail-width"), "251")
    await pointer("pointerdown", 258)
    await pointer("pointermove", 318)
    await pointer("pointerup", 318)
    assert.equal(width(), "311px")
    await pointer("pointerdown", 318)
    await pointer("pointermove", 140)
    await pointer("pointerup", 140)
    assert.equal(width(), "220px")
    assert.equal(localStorage.getItem("shiye-rail-width"), "220")
    await act(() => button.click())
    assert.equal(width(), "64px")
    assert.equal(openWidth(), "220px")
  } finally {
    await act(() => root.unmount())
    window.close()
  }
})
