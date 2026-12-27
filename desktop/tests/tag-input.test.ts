import { test } from "node:test"
import assert from "node:assert/strict"
import { filterTagSuggestions, normalizeTagText, parseTagDraft } from "../src/services/tagInput.ts"

test("normalizeTagText strips whitespace and leading hashes", () => {
  assert.equal(normalizeTagText("  ##设计规范  "), "设计规范")
  assert.equal(normalizeTagText("#"), "")
})

test("parseTagDraft validates empty, duplicate, over-length, and comma-separated tags", () => {
  assert.deepEqual(parseTagDraft("   ", []), {
    ok: false,
    reason: "empty",
    candidates: [],
    feedback: "",
  })

  assert.deepEqual(parseTagDraft("#工作", ["工作"]), {
    ok: false,
    reason: "duplicate",
    candidates: [],
    feedback: "标签「#工作」已添加",
  })

  assert.deepEqual(parseTagDraft("这是一个超过十二个字的超长标签名", []), {
    ok: false,
    reason: "too_long",
    candidates: [],
    feedback: "标签最多 12 个字",
  })

  assert.deepEqual(parseTagDraft("工作, #灵感， 工作 ， 复盘", ["工作"]), {
    ok: true,
    candidates: ["灵感", "复盘"],
    feedback: "",
  })
})

test("filterTagSuggestions excludes added tags and matches case-insensitively without leading hash", () => {
  const all = ["工作", "Design", "灵感", "产品规划"]
  assert.deepEqual(filterTagSuggestions(all, ["工作"], ""), ["Design", "灵感", "产品规划"])
  assert.deepEqual(filterTagSuggestions(all, ["工作"], "#des"), ["Design"])
  assert.deepEqual(filterTagSuggestions(all, ["工作"], "灵感"), ["灵感"])
})
