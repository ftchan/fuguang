import test from "node:test"
import assert from "node:assert/strict"
import { canCloseTab, closeShortcutTarget, startWorkspace, workspaceReducer as reduce, type WorkspaceState, type WorkspaceTab } from "../src/services/workspaceTabs"

const note: WorkspaceTab = { id: "doc-a", screen: "library", libraryId: "inbox", documentId: "a", editing: true }
const ai: WorkspaceTab = { id: "ai", screen: "ai" }
const open = (state: WorkspaceState, tab: WorkspaceTab) => reduce(state, { type: "open", tab })

test("仅剩主页时关闭快捷键在 macOS 隐藏窗口，其他平台关闭窗口", () => {
  const home = startWorkspace()
  assert.equal(canCloseTab(home, "home"), false)
  const multiple = open(home, note)
  for (const mac of [true, false]) {
    const target = mac ? "hide" : "window"
    assert.equal(closeShortcutTarget(home, mac), target)
    assert.equal(closeShortcutTarget(multiple, mac), "tab")
    assert.equal(closeShortcutTarget(reduce(multiple, { type: "select", id: "home" }), mac), undefined)
    assert.equal(closeShortcutTarget(reduce(multiple, { type: "close", id: note.id }), mac), target)
    assert.equal(closeShortcutTarget(startWorkspace("memos"), mac), "tab")
  }
})

test("normal reopen preserves the current draft and explicit links can select the published version", () => {
  const state = open(open(startWorkspace(), note), ai)
  const again = open(state, { ...note, editing: false })
  assert.equal(again.active, note.id)
  assert.equal(again.tabs.length, 3)
  assert.equal(again.tabs[1].editing, true)
  const linked = reduce(again, { type: "open", tab: { ...note, editing: false }, refresh: true })
  assert.equal(linked.tabs[1].editing, false)
  assert.equal(again.tabs[1].editing, true)
})

test("reopening a destination selects its existing tab and preserves the order", () => {
  const state = open(open(startWorkspace(), ai), note)
  const next = open(state, ai)
  assert.equal(next.active, ai.id)
  assert.deepEqual(next.tabs.map(t => t.id), ["home", "ai", "doc-a"])
  assert.deepEqual(open(next, { id: "home", screen: "home" }).tabs, state.tabs)
})

test("closing selects the nearest surviving sibling and never leaves an empty window", () => {
  let state = open(open(startWorkspace(), note), ai)
  state = reduce(state, { type: "select", id: note.id })
  state = reduce(state, { type: "close", id: note.id })
  assert.equal(state.active, "ai")
  state = reduce(state, { type: "close", id: "home" })
  assert.equal(state.active, "ai")
  assert.deepEqual(reduce(state, { type: "close", id: "ai" }), startWorkspace())
})

test("removing a library clears only affected tabs, including the visible note", () => {
  const other = { ...note, id: "doc-b", documentId: "b" }
  const state = open(open(open(startWorkspace(), ai), note), other)
  const next = reduce(state, { type: "remove", ids: [note.id, other.id] })
  assert.deepEqual(next, open(startWorkspace(), ai))
  assert.equal(reduce(next, { type: "select", id: note.id }), next)
})

test("title and edit state are independent for two documents in the same library", () => {
  const state = open(open(startWorkspace(), note), { ...note, id: "doc-b", documentId: "b" })
  const next = reduce(state, { type: "update", id: note.id, patch: { title: "标题", editing: false } })
  assert.equal(next.tabs[1].title, "标题")
  assert.equal(next.tabs[2].title, undefined)
  assert.equal(next.tabs[2].editing, true)
  assert.equal(next.active, "doc-b")
})

test("reconcile moved, trashed and newly opened documents without overwriting active edits", () => {
  const second = { ...note, id: "doc-b", documentId: "b" }
  const state = open(open(open(startWorkspace(), note), second), { ...note, id: "doc-c", documentId: "c", title: "未保存" })
  const next = reduce(state, { type: "reconcile", ids: ["a","b","c"], rows: [
    { id:"a", libraryId:"other", title:"移动后" }, { id:"c", libraryId:"inbox", title:"旧标题" },
  ] })
  assert.deepEqual(next.tabs.map(t => t.id), ["home","doc-a","doc-c"])
  assert.equal(next.tabs[1].libraryId, "other")
  assert.equal(next.tabs[2].title, "未保存")
  assert.equal(reduce(next, { type: "reconcile", ids: ["b"], rows: [] }), next)
})

test("开始页始终固定，多标签和批量移除均保留主页，普通页面仍可关闭", () => {
  const home = startWorkspace()
  assert.equal(canCloseTab(home, "home"), false)
  assert.equal(reduce(home, { type: "close", id: "home" }), home)
  const background = open(home, ai)
  const active = reduce(background, { type: "select", id: "home" })
  for (const state of [background, active]) {
    assert.equal(canCloseTab(state, "home"), false)
    assert.equal(reduce(state, { type: "close", id: "home" }), state)
    assert.deepEqual(reduce(state, { type: "remove", ids: ["home", "ai"] }), home)
  }
  assert.equal(canCloseTab(active, "ai"), true)
  assert.deepEqual(reduce(active, { type: "close", id: ai.id }), home)
  assert.equal(canCloseTab(startWorkspace("ai"), "ai"), true)
})

test("bulk close follows the clicked tab and keeps a later-opened home pinned first", () => {
  const state = open(open(open(startWorkspace("memos"), note), {id:"home", screen:"home"}), ai)
  const left = reduce(state, { type: "close", id: note.id, scope: "left" })
  assert.deepEqual(left.tabs.map(t => t.id), ["home", note.id, ai.id])
  assert.equal(left.active, ai.id)
  const right = reduce(state, { type: "close", id: note.id, scope: "right" })
  assert.deepEqual(right.tabs.map(t => t.id), ["home", "memos", note.id])
  assert.equal(right.active, note.id)
  const others = reduce(state, { type: "close", id: note.id, scope: "others" })
  assert.deepEqual(others, { tabs: [{id:"home", screen:"home"}, note], active: note.id })
  assert.deepEqual(reduce(state, { type: "close", id: "home", scope: "others" }), startWorkspace())
})

test("empty ranges and stale menu targets leave the workspace unchanged", () => {
  const state = open(startWorkspace(), ai)
  for (const scope of ["left", "right", "others"] as const) {
    assert.equal(reduce(state, { type: "close", id: ai.id, scope }), state)
    assert.equal(reduce(state, { type: "close", id: "gone", scope }), state)
  }
})

test("拖动排序保留活动标签和编辑状态，左右关闭按新顺序执行", () => {
  const state = open(open(open(startWorkspace(), note), ai), {id:"search", screen:"search"})
  const moved = reduce(state, {type:"move", id:note.id, target:"search"})
  assert.deepEqual(moved.tabs.map(t => t.id), ["home", "ai", "search", note.id])
  assert.equal(moved.active, "search")
  assert.equal(moved.tabs[3], note)
  assert.deepEqual(reduce(moved, {type:"move", id:note.id, target:"ai"}), state)
  assert.deepEqual(reduce(moved, {type:"close", id:"search", scope:"right"}).tabs.map(t => t.id), ["home","ai","search"])
})

test("主页不可拖动或被占位，非主页启动时仍能排序", () => {
  const initial = open(startWorkspace("memos"), ai)
  const sorted = reduce(initial, {type:"move", id:"ai", target:"memos"})
  const state = open(sorted, {id:"home", screen:"home"})
  assert.deepEqual(state.tabs.map(t => t.id), ["home","ai","memos"])
  for (const [id,target] of [["home","ai"],["memos","home"],["gone","ai"],["ai","gone"],["ai","ai"]])
    assert.equal(reduce(state, {type:"move", id,target}),state)
})

test("最新置顶紧跟开始，取消置顶移到普通标签最前，保留活动页与草稿", () => {
  const state = open(open(open(startWorkspace(), {id:"search", screen:"search"}), note), ai)
  const pin = (s: WorkspaceState, id: string) => reduce(s, {type:"togglePin", id})
  const sorted = pin(pin(state, note.id), ai.id)
  assert.deepEqual(sorted.tabs.map(t => t.id), ["home","ai","doc-a","search"])
  assert.equal(sorted.active, ai.id)
  assert.equal(sorted.tabs[2].editing, true)
  assert.equal(sorted.tabs[2].pinned, true)
  assert.equal(pin(sorted,"home"), sorted)
  assert.equal(pin(sorted,"gone"), sorted)
  assert.equal(reduce(sorted, {type:"move",id:"search",target:note.id}), sorted)
  assert.equal(reduce(sorted, {type:"move",id:note.id,target:"search"}), sorted)
  const moved = reduce(sorted, {type:"move",id:note.id,target:ai.id})
  assert.deepEqual(moved.tabs.map(t => t.id), ["home","doc-a","ai","search"])
  const unpinned = pin(moved, note.id)
  assert.deepEqual(unpinned.tabs.map(t => t.id), ["home","ai","doc-a","search"])
  assert.equal(unpinned.tabs[2].pinned, false)
  assert.equal(unpinned.active, ai.id)
})

test("非主页启动后再打开开始，置顶标签仍跟在主页后", () => {
  const state = reduce(open(startWorkspace("memos"),note),{type:"togglePin",id:note.id})
  const home = open(state, {id:"home", screen:"home"})
  const refreshed = reduce(home, {type:"open", tab:{...note, editing:false}, refresh:true})
  assert.deepEqual(refreshed.tabs.map(t=>t.id), ["home","doc-a","memos"])
  assert.equal(refreshed.tabs[1].pinned, true)
  assert.equal(refreshed.tabs[1].editing, false)
  assert.deepEqual(reduce(refreshed, {type:"close",id:note.id}).tabs.map(t=>t.id), ["home","memos"])
})
