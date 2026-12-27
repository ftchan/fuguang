import test from "node:test"
import assert from "node:assert/strict"
import { firstDirectoryNote } from "../src/services/firstDirectoryNote"

const entry = (id: string, parentId: string | null, documentId: string | null, pinned = false) =>
  ({ id, parentId, documentId, pinned, knowledgeBaseId: "lib", name: id, position: 0 })

test("sidebar skips empty folders and follows nested catalog order, even when rows are interleaved", () => {
  assert.equal(firstDirectoryNote([
    entry("empty", null, null), entry("group", null, null), entry("last", null, "b"),
    entry("nested", "group", null), entry("first", "nested", "a"),
  ]), "a")
})
test("pinned groups and notes take priority among siblings", () => {
  assert.equal(firstDirectoryNote([
    entry("root", null, "b"), entry("group", null, null, true),
    entry("normal", "group", "a"), entry("pinned", "group", "c", true),
  ]), "c")
})
test("empty libraries have no selected note", () => {
  assert.equal(firstDirectoryNote([]), null)
  assert.equal(firstDirectoryNote([entry("folder", null, null)]), null)
})
