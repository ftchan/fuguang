import { test } from "node:test"
import assert from "node:assert/strict"
import {
  describeMemoFilter,
  hasActiveMemoFilter,
  sortAndFilterMemoTags,
  toggleFilterTag,
} from "../src/services/memoFilter.ts"

test("toggleFilterTag adds and removes tags without mutating original array", () => {
  const initial = ["工作"]
  const added = toggleFilterTag(initial, "灵感")
  assert.deepEqual(added, ["工作", "灵感"])
  assert.deepEqual(initial, ["工作"])
  assert.deepEqual(toggleFilterTag(added, "工作"), ["灵感"])
})

test("sortAndFilterMemoTags prioritizes selected tags, then count desc, and filters ignoring leading # and case", () => {
  const all = [
    { tag: "复盘", count: 2 },
    { tag: "Design", count: 5 },
    { tag: "灵感", count: 8 },
  ]
  const ordered = sortAndFilterMemoTags(all, ["复盘"], "")
  assert.deepEqual(ordered.map((x) => x.tag), ["复盘", "灵感", "Design"])

  const matched = sortAndFilterMemoTags(all, ["不存在标签"], "#des")
  assert.deepEqual(matched, [{ tag: "Design", count: 5 }])

  const keepsMissingSelected = sortAndFilterMemoTags(all, ["归档独有"], "")
  assert.deepEqual(keepsMissingSelected[0], { tag: "归档独有", count: 0 })
})

test("hasActiveMemoFilter and describeMemoFilter cover archive, single/multi tags, and query", () => {
  assert.equal(hasActiveMemoFilter({ archived: false, tags: [] }, ""), false)
  assert.equal(hasActiveMemoFilter({ archived: true, tags: [] }, ""), true)
  assert.equal(hasActiveMemoFilter({ archived: false, tags: ["灵感"] }, ""), true)
  assert.equal(hasActiveMemoFilter({ archived: false, tags: [] }, "关键词"), true)

  assert.equal(describeMemoFilter({ archived: false, tags: [] }), "筛选小记")
  assert.equal(describeMemoFilter({ archived: true, tags: [] }), "筛选：已归档")
  assert.equal(describeMemoFilter({ archived: false, tags: ["灵感"] }), "筛选：#灵感")
  assert.equal(
    describeMemoFilter({ archived: true, tags: ["灵感", "工作"] }),
    "筛选：已归档 · #灵感 等 2 个标签",
  )
})
