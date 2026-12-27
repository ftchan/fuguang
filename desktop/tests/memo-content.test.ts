import { test } from "node:test";
import assert from "node:assert/strict";
import { hasMemoContent, startsMemoDateGroup } from "../src/services/memoContent";

test("empty formatting and whitespace cannot publish", () => {
  for (const content of [[], [{ type: "paragraph" }], [{ type: "paragraph", content: [{ type: "text", text: " \n\t\u00a0\u200b" }] }], [{ type: "taskList", content: [{ type: "taskItem", content: [{ type: "paragraph", content: [{ type: "hardBreak" }] }] }] }]]) {
    assert.equal(hasMemoContent({ type: "doc", content }), false);
  }
});
test("text and image-only memos are publishable", () => {
  assert.equal(hasMemoContent({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: " 想法 " }] }] }), true);
  assert.equal(hasMemoContent({ type: "image", attrs: { src: "blob:local-image" } }), true);
  assert.equal(hasMemoContent({ type: "image", attrs: { assetId: "image-1" } }), true);
  assert.equal(hasMemoContent({ type: "image", attrs: { src: "" } }), false);
});
test("first memo always shows a date heading, subsequent same-day memos do not", () => {
  const morning = new Date(2026, 10, 16, 9).getTime();
  const evening = new Date(2026, 10, 16, 18).getTime();
  const yesterday = new Date(2026, 10, 15, 18).getTime();
  assert.equal(startsMemoDateGroup(morning), true);
  assert.equal(startsMemoDateGroup(evening, morning), false);
  assert.equal(startsMemoDateGroup(morning, yesterday), true);
  assert.equal(startsMemoDateGroup(yesterday, morning), true);
});
