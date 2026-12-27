import assert from "node:assert/strict"
import test from "node:test"
import { aiListWidth, aiWidthLimit, AI_DEFAULT_WIDTH } from "../src/services/aiPane"

test("对话列表限制宽度，聊天内容至少预留 440px", () => {
  assert.equal(aiWidthLimit(960), 400)
  assert.equal(aiWidthLimit(784), 344)
  assert.equal(aiWidthLimit(640), 200)
  assert.equal(aiListWidth(180, 400), 200)
  assert.equal(aiListWidth(310.6, 400), 311)
})

test("窗口收窄不覆盖用户宽度，恢复窗口后沿用原值", () => {
  const saved = 380
  assert.equal(aiListWidth(saved, aiWidthLimit(760)), 320)
  assert.equal(aiListWidth(saved, aiWidthLimit(1040)), saved)
  assert.equal(aiListWidth(NaN, 400), AI_DEFAULT_WIDTH)
})
