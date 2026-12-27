import test from "node:test"
import assert from "node:assert/strict"
import { loadAiConversations, runAiTurn, saveAiConversations, uploadChatFile, type AiConfig, type AiMessage } from "../src/services/ai"
import { chatMessages, fileSpec, parseAnswer, thinkingOptions } from "../src/services/aiContext"
import { db } from "../src/platform/native"
import { DatabaseSync } from "node:sqlite"

const config: AiConfig = {
  baseUrl: "https://api.deepseek.com", format: "openai", model: "deepseek-flash", apiKey: "test", enableTools: false,
}
const context = { noteIds: [], libraryIds: [] }
function question(content: string): AiMessage {
  return { role: "user", id: crypto.randomUUID(), content, createdAt: 1 }
}

test("默认 JSON 输出经校验后持久化，恢复时只携带完整问答", async t => {
  const sqlite = new DatabaseSync(":memory:")
  t.after(() => sqlite.close())
  sqlite.exec("CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT)")
  t.mock.method(db, "runAsync", async (sql: string, ...params: string[]) => sqlite.prepare(sql).run(...params))
  t.mock.method(db, "getFirstAsync", async (sql: string, ...params: string[]) => sqlite.prepare(sql).get(...params))
  const requests: any[] = []
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)))
    return Response.json({
      choices: [{ message: { content: '{"answer":"第一轮"}' } }],
      usage: { prompt_tokens: 42, completion_tokens: 7 },
    })
  })
  const first = question("问题")
  const reply = await runAiTurn({ config, context, history: [first] })
  assert.deepEqual(reply.usage, { input: 42, output: 7 })
  assert.equal(requests[0].response_format.type, "json_object")
  assert.match(requests[0].messages[0].content, /json.*"answer"/)
  const messages: AiMessage[] = [first, { ...reply, id: "a", role: "assistant", createdAt: 2 }]
  await saveAiConversations([{ context, messages, title: "测试", id: "1", createdAt: 1, updatedAt: 2, thinking: "max" }])
  const [saved] = await loadAiConversations()
  assert.deepEqual(saved.messages[1].output, { answer: "第一轮" })
  await runAiTurn({ config, context, thinking: saved.thinking, history: [
    ...saved.messages, question("取消"), question("失败"),
    { ...question(""), role: "assistant", error: "失败" }, question("追问"),
  ] })
  assert.equal(requests[1].reasoning_effort, "max")
  assert.deepEqual(requests[1].messages.slice(1).map((m: AiMessage) => m.content), ["问题", '{"answer":"第一轮"}', "追问"])
})

test("拒绝空、截断和非对象回答，允许自定义 JSON 结构", () => {
  for (const raw of [" ", "{}", '["a"]', '{"answer":" "}', '{"a":']) assert.throws(() => parseAnswer(raw, true))
  assert.throws(() => parseAnswer('{"a":1}', true, true))
  assert.deepEqual(parseAnswer('{"a":1}', true).output, { a: 1 })
  assert.deepEqual(parseAnswer("普通回答", false), { content: "普通回答" })
})

test("思考档位、工具所需字段和第三方兼容隔离", () => {
  assert.deepEqual(thinkingOptions(config, "disabled"), { thinking: { type: "disabled" } })
  assert.deepEqual(thinkingOptions({ ...config, format: "anthropic" }, "low"), { thinking: { type: "enabled" }, output_config: { effort: "low" } })
  const other = { ...config, baseUrl: "https://api.deepseek.com.example.org" }
  assert.deepEqual(thinkingOptions(other, "high"), {})
  const answer: AiMessage = { ...question("答"), role: "assistant", reasoning: "opaque" }
  assert.equal(chatMessages([answer], config, true)[0].reasoning_content, "opaque")
  for (const payload of [chatMessages([answer], config, false), chatMessages([answer], other, true)]) {
    assert.deepEqual(payload, [{ role: "assistant", content: "答" }])
  }
})

test("Files 上传字段顺序、内容、时效及两种协议引用", async t => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.deepseek.com/files")
    const form = await new Request(url, init).formData()
    assert.deepEqual([...form.keys()], ["purpose", "expires_after[anchor]", "expires_after[seconds]", "file"])
    assert.equal(form.get("purpose"), "text_recognition")
    assert.equal(form.get("expires_after[seconds]"), "2592000")
    assert.equal(await (form.get("file") as File).text(), "mock")
    return Response.json({ id: "file-id" })
  })
  const file = await uploadChatFile(config, new File(["mock"], "资料.pdf"), new AbortController().signal)
  const msg = { ...question("总结"), files: [file] }
  assert.deepEqual(chatMessages([msg], config, false)[0].content, [{ type: "text", text: "总结" }, { type: "file", file_id: "file-id" }])
  assert.deepEqual(chatMessages([msg], { ...config, format: "anthropic" }, false)[0].content[1],
    { type: "document", source: { type: "file", file_id: "file-id" } })
  file.expiresAt = 1
  assert.equal(chatMessages([msg], config, false)[0].content, "总结")
  assert.equal(fileSpec({ name: "图.png", size: 8 }).purpose, "user_data")
  assert.throws(() => fileSpec({ name: "大.txt", size: 33 * 1024 ** 2 }))
})
