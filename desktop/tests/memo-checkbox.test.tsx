import { test } from "node:test"
import assert from "node:assert/strict"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { JSDOM } from "jsdom"
import { Checkbox } from "../src/components/ui/checkbox"

test("小记多选使用可聚焦的复选框，选中与禁用状态传递给实际控件", t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "React")
  Object.assign(globalThis, { React })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "React", previous)
    else Reflect.deleteProperty(globalThis, "React")
  })
  for (const checked of [true, false]) {
    const html = renderToStaticMarkup(<Checkbox id="memo-choice" aria-label="选择小记" checked={checked} disabled={!checked} />)
    const input = JSDOM.fragment(html).querySelector<HTMLInputElement>('input[type="checkbox"]')
    assert.ok(input)
    assert.equal(input.id, "memo-choice")
    assert.equal(input.getAttribute("aria-label"), "选择小记")
    assert.equal(input.checked, checked)
    assert.equal(input.disabled, !checked)
    if (checked) assert.equal(input.tabIndex, 0)
  }
})
