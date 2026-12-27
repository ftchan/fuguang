import assert from "node:assert/strict"
import test from "node:test"
import React, { act } from "react"
import { createRoot } from "react-dom/client"
import { JSDOM } from "jsdom"
import { changed, useDataVersion } from "../src/services/data"
import { useQuery } from "../src/services/hooks"

test("目录切换首帧使用准备好的正文，版本或读写范围变化后重新读取", async () => {
  const dom = new JSDOM('<div id="root"></div>')
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.getElementById("root")!)
  const seen: string[] = []
  const reads: string[] = []
  const initial = { version: useDataVersion.getState().version, data: "已发布正文" }
  function View({ scope }: { scope: string }) {
    const result = useQuery(async () => {
      reads.push(scope)
      return "读取 " + scope
    }, [scope], initial)
    seen.push(result.data ?? "加载中")
    return null
  }
  try {
    await act(async () => root.render(<React.StrictMode><View scope="阅读" /></React.StrictMode>))
    assert.ok(seen.length > 0 && seen.every(text => text === initial.data))
    assert.deepEqual(reads, [])
    await act(async () => changed())
    assert.deepEqual(reads, ["阅读"])
    assert.equal(seen.at(-1), "读取 阅读")
    seen.length = 0
    await act(async () => root.render(<React.StrictMode><View scope="草稿" /></React.StrictMode>))
    assert.equal(seen[0], "加载中")
    assert.equal(seen.at(-1), "读取 草稿")
    assert.equal(seen.includes(initial.data), false)
    seen.length = 0
    await act(async () => root.render(<View key="other" scope="另一篇" />))
    assert.equal(seen[0], "加载中")
    assert.equal(seen.at(-1), "读取 另一篇")
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
