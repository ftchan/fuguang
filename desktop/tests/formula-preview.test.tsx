import assert from "node:assert/strict"
import { test } from "node:test"
import React, { act } from "react"
import { createRoot } from "react-dom/client"
import { JSDOM } from "jsdom"
import { FormulaPreview } from "../src/components/FormulaPreview"

test("standalone formula preview clears stale output and recovers while typing", () => {
  const dom = new JSDOM("<!doctype html><body><main></main></body>")
  const { document } = dom.window
  Object.assign(globalThis, { window: dom.window, document, IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.querySelector("main")!
  const root = createRoot(host)
  const update = (source: string) => act(() => { root.render(<FormulaPreview source={source}/>) })
  try {
    update("  x^2  ")
    assert.equal(host.querySelector(".katex-display annotation")?.textContent, "x^2")
    update("x^{")
    assert.equal(host.querySelector(".katex"), null)
    assert.match(host.textContent, /无法预览/)
    update(String.raw`\frac{1}{2}`)
    assert.ok(host.querySelector(".katex-display .mfrac"))
    assert.equal(host.querySelector("[data-error]"), null)
    update(" ")
    assert.equal(host.querySelector(".katex"), null)
    assert.match(host.textContent, /输入 LaTeX/)
  } finally {
    act(() => root.unmount())
    dom.window.close()
  }
})
