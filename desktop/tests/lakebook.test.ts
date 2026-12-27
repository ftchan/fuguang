import test from "node:test"
import assert from "node:assert/strict"
import { JSDOM } from "jsdom"
import { zlibSync, strToU8, strFromU8 } from "fflate"
import { packTar } from "modern-tar"
import { parseLakebook, lakeContent } from "../src/services/lakebook"
import { assetIds } from "../src/services/data"
import { canEdit } from "../../packages/core/src/domain/document"

const dom = new JSDOM("<!doctype html>")
Object.assign(globalThis, { document: dom.window.document, window: dom.window })
const url = "https://cdn.nlark.com/a.png"
const toc = `- type: TITLE
  uuid: group
  title: 第一组
- type: DOC
  uuid: note
  parent_uuid: group
  url: abc`

async function archive(body: string, tocYml = toc, format = "lake", draft = "<p>草稿</p>", body_asl = "") {
  const meta = JSON.stringify({ book: { tocYml }, docs: [{ slug: "abc" }] })
  const doc = {
    slug: "abc",
    format,
    title: "示例",
    body,
    body_draft: draft, body_asl,
  }
  function entry(name: string, value: unknown) {
    const body = new TextEncoder().encode(JSON.stringify(value))
    return { header: { name, size: body.length }, body }
  }
  return packTar([
    entry("root/$meta.json", { meta }),
    entry("root/abc.json", { doc }),
  ])
}

test("Lakebook maps folders, drafts, checkboxes, code and deduplicated local images", async () => {
  const book = await parseLakebook(
    await archive(`<div class="lake-content">
    <p><img src="${url}" width="300" assetId="fake"></p><p><img src="${url}"></p>
    <ul class="ne-tl"><li><input type="checkbox" checked>完成</li></ul>
    <pre data-language="shell"><code>echo ok</code></pre>
    <div class="ne-quote"><p>引用</p></div></div>`),
  )
  assert.equal(book.entries.length, 2)
  assert.equal(book.entries[1].parent, book.entries[0].key)
  assert.deepEqual([...book.images], [url])
  const page = book.entries[1].page!
  const result = lakeContent(page.body, new Map([[url, "local"]]))
  assert.ok(canEdit(result))
  assert.deepEqual(assetIds(result.payload), ["local"])
  const blocks = result.payload.content!
  assert.deepEqual(
    blocks.map((n) => n.type),
    ["image", "image", "taskList", "codeBlock", "blockquote"],
  )
  assert.equal(blocks[0].attrs?.width, 300)
  assert.equal(blocks[2].content![0].attrs?.checked, true)
  assert.equal(blocks[3].attrs?.language, "shell")
  assert.ok(!JSON.stringify(result).includes("cdn.nlark.com"))
  assert.match(JSON.stringify(lakeContent(page.draft!, new Map())), /草稿/)
})

test("Lakebook keeps failed images and media as links and strips unsafe markup", async () => {
  const book = await parseLakebook(
    await archive(`<p><img src="${url}"></p>
 <img src="https://cdn.nlark.com.example.org/other">
 <script>secret</script><a href="javascript:alert(1)">文本</a>
 <div data-type="documentEmbed" documentId="fake"><a href="https://www.yuque.com/video">视频</a></div>`),
  )
  assert.deepEqual([...book.images], [url])
  const result = JSON.stringify(
    lakeContent(book.entries[1].page!.body, new Map()),
  )
  assert.ok(
    result.includes(url) && result.includes("https://www.yuque.com/video"),
  )
  assert.doesNotMatch(result, /secret|javascript:|documentEmbed|fake/)
})

test("Lakebook rejects broken archives and invalid directory references", async () => {
  await assert.rejects(parseLakebook(new Uint8Array([1, 2, 3])))
  await assert.rejects(
    parseLakebook(
      await archive("<p>x</p>", toc.replace("url: abc", "url: missing")),
    ),
    /缺少/,
  )
})

function workbook(sheets: unknown[]) {
  const sheet = strFromU8(zlibSync(strToU8(JSON.stringify(sheets))), true)
  return JSON.stringify({ format: "lakesheet", type: "Sheet", sheet })
}

test("LakeSheet keeps worksheet names, sparse values, line breaks and draft versions as editable tables", async () => {
  const body = workbook([
    { name: "第一页", data: {
      0: { 0: { v: " 标题 " }, 2: { v: 0 } },
      2: { 1: { v: "甲\n乙" }, 2: { v: false } },
      800: { 5: { s: 1 } },
    } },
    { name: "第二页", data: { 0: { 0: { v: "<img src='x'>" } } } },
  ])
  const draft = workbook([{ name: "草稿页", data: { 0: { 0: { v: "新值" } } } }])
  const book = await parseLakebook(await archive(body, toc, "lakesheet", draft))
  assert.equal(book.images.size, 0)
  assert.equal(book.entries[1].parent, "group")
  const page = book.entries[1].page!
  const result = lakeContent(page.body, new Map())
  assert.ok(canEdit(result))
  const blocks = result.payload.content!
  assert.deepEqual(blocks.map(b => b.type), ["heading", "table", "heading", "table"])
  assert.equal(blocks[2].content![0].text, "第二页")
  const rows = blocks[1].content!
  assert.equal(rows.length, 3)
  assert.ok(rows.every(row => row.content?.length === 3))
  const cell = (r: number, c: number) => rows[r].content![c].content![0].content
  assert.equal(cell(0, 0)?.[0].text, " 标题 ")
  assert.equal(cell(0, 2)?.[0].text, "0")
  assert.equal(cell(1, 0), undefined)
  assert.equal(cell(2, 2)?.[0].text, "false")
  assert.deepEqual(cell(2, 1)?.map(n => n.text ?? n.type), ["甲", "hardBreak", "乙"])
  assert.match(JSON.stringify(blocks[3]), /<img src='x'>/)
  assert.match(JSON.stringify(lakeContent(page.draft!, new Map())), /新值/)
})

test("LakeSheet identifies damaged or excessively sparse workbooks before creating tables", async () => {
  const huge = workbook([{ data: { 1000000: { 1000000: { v: "x" } } } }])
  await assert.rejects(parseLakebook(await archive(huge, toc, "lakesheet", huge)), /超过 10 万/)
  await assert.rejects(parseLakebook(await archive('{"sheet":"broken"}', toc, "lakesheet")), /语雀表格「示例」解析失败/)
})

import {MarkdownCodec} from "../../packages/core/src/domain/MarkdownCodec"
const aslCard=(name:string,data:object)=>'<card name="'+name+'" type="inline" value="data:'+encodeURIComponent(JSON.stringify(data))+'"></card>'
test("ASL augments native HTML tables, formatting, lists, formulas, columns and safe attachment references",async()=>{
 const signed="https://cdn.nlark.com/yuque/test?Signature=temporary"
 const html='<p style="line-height:2.5;text-align:justify;text-indent:2em"><span style="text-decoration:underline">甲</span><sup>乙</sup><sub>丙</sub><span id="m"></span></p>'+
 '<ol ne-level="1"><li>一</li></ol><ol class="ne-list-wrap"><ol ne-level="2"><li>二</li></ol></ol><ol class="ne-list-wrap"><ol ne-level="3"><li>三</li></ol></ol>'+
 '<table id="table1"><tr style="height:30px"><td width="140" style="background-color:#ffff00;vertical-align:bottom"><img src="'+url+'"></td></tr></table>'+
 '<div class="ne-alert"><p>醒目</p></div><details class="lake-collapse"><summary>折叠标题</summary><p>正文</p></details>'+
 '<article class="lake-columns"><article class="lake-column-item"><p>左栏</p></article><article class="lake-column-item"><p>右栏</p></article></article>'+
 '<div id="f"></div><div id="v"></div><div id="u"></div><yu-card file="fake"></yu-card>'
 const asl=aslCard('table',{id:'table1'})+aslCard('math',{id:'m',code:'x^2'})+
 aslCard('file',{id:'f',downloadSrc:signed,name:'资料.zip',download:true})+aslCard('video',{id:'v',downloadSrc:signed+'1',download:false})+aslCard('new-type',{id:'u',originData:'secret'})
 const b=await parseLakebook(await archive(html,toc,'lake','<p>草稿</p>',asl))
 assert.deepEqual([...b.files.keys()],[signed])
 assert.deepEqual([...b.images],[url])
 const file={hash:'a'.repeat(64),size:1,parts:['b'.repeat(64)]}
 const doc=lakeContent(b.entries[1].page!.body,new Map([[url,'image-1']]),new Map([[signed,file]]))
 assert.ok(canEdit(doc))
 const nodes=doc.payload.content!
 assert.equal(nodes[0].attrs?.lineSpacing,2.5)
 assert.equal(nodes[0].attrs?.firstIndent,2)
 assert.equal(nodes[0].attrs?.textAlign,'justify')
 assert.deepEqual(nodes[0].content!.slice(0,3).map(n=>n.marks?.[0]?.type),['underline','sup','sub'])
 assert.equal(nodes[1].content?.[0].content?.[1].content?.[0].content?.[1].type,'orderedList')
 const tr=nodes.find(n=>n.type==='table')!.content![0]
 assert.equal(tr.attrs?.rowHeight,30)
 assert.equal(tr.content![0].attrs?.vertical,'bottom')
 assert.deepEqual(assetIds(doc.payload),['image-1'])
 assert.equal(nodes.filter(n=>n.type==='yuCard').length,3)
 assert.deepEqual(nodes.find(n=>n.attrs?.kind==='file')!.attrs?.file,file)
 assert.doesNotMatch(JSON.stringify(doc),/temporary|secret|fake/)
 const {markdown}=new MarkdownCodec().encode(doc,()=>'/a.png')
 for(const word of ['$x^2$','左栏','右栏','资料.zip','折叠标题','醒目','正文'])assert.ok(markdown.includes(word),word)
})

import { mapAttributes, maxDepth, newMindMap, newTopic, readMindMap, renameTopic, topicText } from "../src/services/mindMap"
import { adaptMindMap } from "../src/components/mindMapAdapter"

test("Lake mind maps replace preview images without downloading and preserve the board tree", async () => {
  const root = {
    id: "center", html: "计划", type: "mindmap", children: [
      { id: "a", html: "<span style='font-weight:bold'>研究</span>", treeEdge: { stroke: "#123456" } },
      { id: "b", html: "发布", layout: { quadrant: 2 }, children: [{ id: "c", html: "评审" }] },
    ],
  }
  const value = { id: "map1", src: url, diagramData: { head: { version: "2.0.0" }, body: [root] }, viewportOption: "adapt" }
  const book = await parseLakebook(await archive('<p><img id="map1" src="'+url+'"></p>', toc, "lake", "", aslCard("board", value)))
  assert.equal(book.images.size, 0)
  const page = book.entries[1].page!
  assert.deepEqual(page.warnings, [])
  const result = lakeContent(page.body, new Map())
  assert.ok(canEdit(result))
  const cards = result.payload.content!
  assert.equal(cards.length, 1)
  const card = cards[0]
  assert.equal(card.type, "yuCard")
  assert.equal(card.attrs?.kind, "board")
  assert.equal(card.attrs?.id, "map1")
  const map = readMindMap(card.attrs?.source)!
  assert.deepEqual(map.value, value)
  assert.match(new MarkdownCodec().encode(result, () => "").markdown, /研究[\s\S]*发布[\s\S]*评审/)
  const adapter = adaptMindMap(map.value.diagramData.body[0])
  const tree = adapter.data.nodeData
  const [right, left] = tree.children!
  assert.equal(adapter.count, 4)
  assert.equal(adapter.data.direction, 2)
  assert.equal(right.direction, 1)
  assert.equal(right.branchColor, "#123456")
  assert.equal(right.style?.fontWeight, "bold")
  assert.equal(left.direction, 0)
  assert.equal(adapter.restore(tree), map.value.diagramData.body[0])
  left.children![0].topic = "A < B & C"
  const changed = adapter.restore(tree)
  const attrs = mapAttributes(map, changed)
  assert.match(attrs.detail, /A < B & C/)
  const saved = readMindMap(attrs.source)!
  assert.equal(saved.value.src, null)
  assert.deepEqual(saved.value.diagramData.head, value.diagramData.head)
  assert.deepEqual(saved.value.diagramData.body[0].children![0], root.children[0])
  assert.deepEqual(map.value, value)
})

test("new mind maps survive storage and treat pasted labels as text", () => {
  const map = newMindMap()
  const root = map.value.diagramData.body[0]
  const child = renameTopic(newTopic(""), "<img src=x onerror=alert(1)> & text")
  const updated = { ...root, children: [child] }
  const saved = readMindMap(mapAttributes(map, updated).source)!
  assert.equal(topicText(saved.value.diagramData.body[0].children![0]), "<img src=x onerror=alert(1)> & text")
  assert.equal(topicText({ id: "n", html: "前<script>bad()</script><br>后" }), "前\n后")
  assert.deepEqual(root.children, [])
})

test("malformed, duplicate, oversized and mixed boards fall back without losing objects", async () => {
  const root = { id: "r", type: "mindmap", html: "中心" }
  const board = (...body: object[]) => ({ name: "board", value: { id: "mixed", diagramData: { body } } })
  const mixed = board(root, { type: "geometry", id: "x" })
  for (const data of [mixed, board({ ...root, children: [root] }), board({ ...root, children: "invalid" }),
    board({ ...root, children: Array.from({ length: 1000 }, (_, i) => ({ html: "", id: String(i) })) })]) {
    assert.equal(readMindMap(JSON.stringify(data)), undefined)
  }
  let branch = newTopic("叶子")
  for (let i = 0; i < maxDepth; i++) branch = { ...newTopic("分支"), children: [branch] }
  assert.equal(readMindMap(JSON.stringify(board({ ...branch, type: "mindmap" }))), undefined)
  const book = await parseLakebook(await archive('<div id="mixed"></div>', toc, "lake", "", aslCard("board", mixed.value)))
  const page = book.entries[1].page!
  assert.ok(page.warnings.length)
  assert.deepEqual(JSON.parse(String(lakeContent(page.body, new Map()).payload.content![0].attrs?.source)), mixed)
})

test("Mind Elixir can fold, move and insert nodes without serializing parent cycles or losing Lake metadata", () => {
  const leaf = { ...newTopic("叶子"), id: 'unsafe"]', extra: { code: 123 } }
  const branch = { ...newTopic("分支"), children: [leaf] }
  const root = { ...newTopic("根"), children: [branch, newTopic("同级")] }
  const source = JSON.stringify(root)
  const { data: { nodeData: tree }, restore } = adaptMindMap(root)
  const [first, second] = tree.children!
  const child = first.children![0]
  assert.match(child.id, /^lake-\d+$/)
  first.expanded = false
  child.parent = first
  assert.equal(restore(tree), root)
  first.children = []
  child.parent = second
  second.children = [child, { id: "new", topic: "<b>" }]
  second.direction = 0
  tree.children = [second]
  const saved = restore(tree)
  assert.equal(saved.children!.length, 1)
  assert.equal(saved.children![0].layout?.quadrant, 2)
  assert.equal(saved.children![0].children![0], leaf)
  assert.equal(saved.children![0].children![1].html, "&lt;b&gt;")
  assert.doesNotMatch(JSON.stringify(saved), /parent|expanded/)
  assert.equal(JSON.stringify(root), source)
  tree.children.push(child)
  assert.throws(() => restore(tree), /重复/)
  tree.children = Array.from({ length: 1000 }, (_, i) => ({ id: String(i), topic: "节点" }))
  assert.throws(() => restore(tree), /1,000/)
})
