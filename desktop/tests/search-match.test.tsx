import React from "react"
import { test } from "node:test"
import assert from "node:assert/strict"
import { renderToStaticMarkup } from "react-dom/server"
import { SearchMatch } from "../src/components/SearchMatch"
import { searchSource } from "@yumo/core/domain/knowledge.ts"

function render(text: string, needle: string, snippet = false) {
  return renderToStaticMarkup(<SearchMatch {...{text, needle, snippet}}/>).replace(/<\/?span[^>]*>/g, "")
}

test("highlights literal repeated matches without changing spelling or interpreting markup", () => {
  assert.equal(render("<Ａ+B> a+b", "a+b"), "&lt;<mark>Ａ+B</mark>&gt; <mark>a+b</mark>")
  assert.equal(render("ﬃ   搜\n索", "搜 索"), "ﬃ <mark>搜 索</mark>")
  assert.equal(render("e\u0301月", "é"), "<mark>e\u0301</mark>月")
  assert.equal(render("搜索", ""), "搜索")
})

test("keeps late hits visible, with the matching draft block as navigation target", () => {
  const { blockId, text } = searchSource({type:"doc", content:[
    {type:"paragraph",attrs:{id:"first"},content:[{type:"text",text:"开头"}]},
    {type:"paragraph",attrs:{id:"second"},content:[{type:"text",text:"前".repeat(300)+" ".repeat(200)+"重点"+"后".repeat(300)}]},
  ]}, "重点")
  assert.equal(blockId, "second")
  assert.match(render(text, "重点", true), /^…前{9} <mark>重点<\/mark>后+…$/)
})
