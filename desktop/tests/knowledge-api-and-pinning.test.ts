import test, { type TestContext } from "node:test"
import { aiCredentials } from "../src/services/access"
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import type { SQLiteDatabase } from "../../packages/core/src/ports"
import { initializeDatabase } from "../../packages/core/src/storage/database"
import { DocumentRepository } from "../../packages/core/src/storage/DocumentRepository"
import { flattenDirectory } from "../../packages/core/src/domain/directory"
import { createKnowledgeApi, fuzzyScore, parseTimeBoundary } from "../../packages/core/src/api/knowledgeApi"
import { resolveAnthropicEndpoint, resolveOpenAiEndpoint } from "../src/services/ai"

function createMemoryDb(raw = new DatabaseSync(":memory:")): SQLiteDatabase {
  raw.exec("PRAGMA foreign_keys=ON;")
  const db: SQLiteDatabase = {
    async getAllAsync<T>(sql: string, ...params: unknown[]) {
      return raw.prepare(sql).all(...(params as any[])) as T[]
    },
    async getFirstAsync<T>(sql: string, ...params: unknown[]) {
      return (raw.prepare(sql).get(...(params as any[])) as T | undefined) ?? null
    },
    async runAsync(sql: string, ...params: unknown[]) {
      const r = raw.prepare(sql).run(...(params as any[]))
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }
    },
    async execAsync(sql: string) {
      raw.exec(sql)
    },
    async withExclusiveTransactionAsync(task) {
      raw.exec("BEGIN IMMEDIATE")
      try {
        const tx: SQLiteDatabase = { ...db, withExclusiveTransactionAsync: nested => nested(tx) }
        await task(tx)
        raw.exec("COMMIT")
      } catch (error) {
        raw.exec("ROLLBACK")
        throw error
      }
    },
  }
  return db
}

function docEnvelope(heading: string, body: string) {
  return {
    type: "richtext",
    schemaVersion: 1,
    payload: {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: heading }] },
        { type: "paragraph", content: [{ type: "text", text: body }] },
      ],
    },
  }
}

test("旧库中挂在多级节点下的小记升级后独立保留，笔记和分组位置不变", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const parent = await repo.createGroup("inbox", "一级")
  const child = await repo.createGroup("inbox", "二级", parent)
  const note = await repo.create("note", "inbox", "笔记")
  await repo.moveDocument(note, "inbox", child)
  // Reproduce v3 rows with an owner, a nested directory entry and two versions.
  const memo = await repo.create("note", "inbox", "旧小记", docEnvelope("要点", "正文"))
  await repo.moveDocument(memo, "inbox", child)
  await repo.publish(memo, 1)
  await repo.save(memo, 1, "编辑中", docEnvelope("要点", "草稿"))
  await repo.metadata(memo, { tags: ["学习"], pinned: true })
  await repo.recordView(memo)
  await db.execAsync("PRAGMA ignore_check_constraints=ON; PRAGMA user_version=3")
  await db.runAsync("UPDATE documents SET presentation='memo' WHERE id=?", memo)
  await db.execAsync("PRAGMA ignore_check_constraints=OFF")
  const original = await repo.get(memo)
  await initializeDatabase(db)
  await initializeDatabase(db)
  assert.deepEqual(await repo.get(memo), { ...original, knowledgeBaseId: null })
  assert.equal((await repo.published(memo))?.title, "旧小记")
  assert.equal((await db.getAllAsync("SELECT revision FROM revisions WHERE document_id=?", memo)).length, 2)
  assert.equal(await db.getFirstAsync("SELECT id FROM directory_entries WHERE document_id=?", memo), null)
  assert.deepEqual(await db.getAllAsync("PRAGMA foreign_key_check"), [])
  const rows = flattenDirectory(await repo.directory("inbox"), { [child]: true })
  assert.deepEqual(rows.map(r => [r.item.name, r.depth]), [["一级", 0], ["二级", 1], ["笔记", 2]])
  assert.equal((await repo.recentBrowsing())[0].id, memo)
  assert.deepEqual(await repo.recentBrowsing("notes"), [])
})

test("小记无需任何知识库，只有明确转为笔记才分配目录", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  await repo.trashLibrary("inbox")
  await repo.emptyTrash([], ["inbox"])
  const id = await repo.create("memo", null, "想法", docEnvelope("记录", "内容"))
  await repo.save(id, 1, "更新", docEnvelope("记录", "新内容"))
  await repo.publish(id, 2)
  assert.deepEqual(await repo.libraries(), [])
  assert.equal((await repo.get(id))?.knowledgeBaseId, null)
  await repo.trashDocument(id)
  await repo.restoreDocument(id)
  assert.equal((await repo.list({ presentation: "memo" }))[0].id, id)
  const lib = await repo.putLibrary("独立库")
  await assert.rejects(repo.moveDocument(id, lib), /无法移动/)
  assert.deepEqual(await repo.directory(lib), [])
  await repo.metadata(id, { presentation: "note" })
  await repo.metadata(id, { presentation: "note" })
  assert.equal((await repo.get(id))?.knowledgeBaseId, lib)
  assert.deepEqual((await repo.directory(lib)).map(r => r.documentId), [id])
  await repo.metadata(id, { presentation: "memo" })
  assert.deepEqual(await repo.directory(lib), [])
  assert.equal((await repo.get(id))?.knowledgeBaseId, null)
  assert.equal((await repo.published(id))?.revision, 2)
})

test("note and directory node pinning sorts pinned items to the top", async (t) => {
  // Directory positions use milliseconds. Equal positions sort by random ID.
  t.mock.timers.enable({ apis: ["Date"], now: 1700000000000 })
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)

  const libId = await repo.putLibrary("产品设计库", "界面与交互规划")
  const n1 = await repo.create("note", libId, "第一篇普通笔记", docEnvelope("概览", "初始内容"))
  t.mock.timers.tick(1)
  const n2 = await repo.create("note", libId, "第二篇待置顶笔记", docEnvelope("细节", "核心规范"))
  t.mock.timers.tick(1)
  const groupId = await repo.createGroup(libId, "架构目录节点")

  let entries = await repo.directory(libId)
  assert.equal(entries[0].documentId, n1)

  // Pin second note via directory entry API
  const n2Entry = entries.find((e) => e.documentId === n2)!
  await repo.setDirectoryEntryPinned(n2Entry.id, true)

  entries = await repo.directory(libId)
  let flat = flattenDirectory(entries, { [groupId]: true })
  assert.equal(entries[0].documentId, n2)
  assert.equal(entries[0].pinned, true)
  assert.equal(flat[0].item.documentId, n2)

  // Pin directory folder node
  await repo.setDirectoryEntryPinned(groupId, true)
  entries = await repo.directory(libId)
  flat = flattenDirectory(entries, { [groupId]: true })
  assert.deepEqual(
    entries.filter((e) => e.pinned).map((e) => e.id).sort(),
    [groupId, n2Entry.id].sort(),
  )
  assert.equal(flat[0].item.pinned, true)
  assert.equal(flat[1].item.pinned, true)
  assert.equal(flat[2].item.documentId, n1)

  // Unpin note via repo.metadata (same path as publish bar '...' menu)
  await repo.metadata(n2, { pinned: false })
  entries = await repo.directory(libId)
  assert.equal(entries[0].id, groupId)
  assert.equal(entries[0].pinned, true)
  assert.equal(entries.find((e) => e.documentId === n2)?.pinned, false)

  // Unpin folder node restores original order
  await repo.setDirectoryEntryPinned(groupId, false)
  entries = await repo.directory(libId)
  assert.equal(entries[0].documentId, n1)
  assert.equal(entries.some((e) => e.pinned), false)
})

test("Knowledge API supports fuzzy, title, tag, and time range queries for libraries, notes, and memos", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const api = createKnowledgeApi(repo)

  const libId = await repo.putLibrary("前端工程规范", "桌面与移动端架构沉淀")
  const noteA = await repo.create("note", libId, "桌面三栏卡片布局设计", docEnvelope("方案 B+", "目录与正文合在一张圆角卡片内"))
  const noteB = await repo.create("note", libId, "本地同步冲突排查指南", docEnvelope("S3 同步", "三方合并与增量备份说明"))
  await repo.metadata(noteA, { tags: ["设计", "桌面"], pinned: true })
  await repo.metadata(noteB, { tags: ["同步", "工程"] })

  const memo1 = await repo.create("memo", "inbox", "", docEnvelope("灵感", "支持 Anthropic 和 OpenAI 双格式对话"))
  const memo2 = await repo.create("memo", "inbox", "", docEnvelope("回顾", "整理上周设计评审遗留项"))
  await repo.metadata(memo1, { tags: ["AI", "产品"] })
  await repo.metadata(memo2, { tags: ["设计"] })

  // Adjust timestamps to test time range filtering deterministically
  const nov10 = Date.parse("2026-11-10T10:00:00Z")
  const nov25 = Date.parse("2026-11-25T10:00:00Z")
  await db.runAsync("UPDATE documents SET created_at=?, updated_at=? WHERE id=?", nov10, nov10, noteB)
  await db.runAsync("UPDATE documents SET created_at=?, updated_at=? WHERE id=?", nov25, nov25, noteA)
  await db.runAsync("UPDATE documents SET created_at=?, updated_at=? WHERE id=?", nov10, nov10, memo2)
  await db.runAsync("UPDATE documents SET created_at=?, updated_at=? WHERE id=?", nov25, nov25, memo1)

  // 1. Library search & read
  const libs = await api.searchLibraries({ query: "前端规范" })
  assert.equal(libs.total, 1)
  assert.equal(libs.items[0].id, libId)

  const readLib = await api.readLibrary({ name: "前端工程" })
  assert.equal(readLib.library.id, libId)
  assert.equal(readLib.notes.length, 2)
  assert.equal(readLib.directory[0].documentId, noteA)

  // 2. Note search: fuzzy query, title, tags, time range, pinnedOnly
  const fuzzyNotes = await api.searchNotes({ query: "三栏 卡片" })
  assert.equal(fuzzyNotes.total, 1)
  assert.equal(fuzzyNotes.items[0].id, noteA)

  const byTag = await api.searchNotes({ tags: ["同步"] })
  assert.equal(byTag.total, 1)
  assert.equal(byTag.items[0].id, noteB)

  const byTime = await api.searchNotes({ updatedAfter: "2026-11-20", updatedBefore: "2026-11-29" })
  assert.equal(byTime.total, 1)
  assert.equal(byTime.items[0].id, noteA)

  const pinnedOnly = await api.searchNotes({ pinnedOnly: true })
  assert.equal(pinnedOnly.total, 1)
  assert.equal(pinnedOnly.items[0].id, noteA)

  // 3. Read note by title & Markdown output
  const detail = await api.readNote({ title: "卡片布局" })
  assert.equal(detail.id, noteA)
  assert.match(detail.markdown, /## 方案 B\+/)
  assert.match(detail.markdown, /圆角卡片/)

  // 4. Memo search & read & tags
  const memosByQuery = await api.searchMemos({ query: "Anthropic", tags: ["AI"], createdAfter: "2026-11-20" })
  assert.equal(memosByQuery.total, 1)
  assert.equal(memosByQuery.items[0].id, memo1)

  const memoDetail = await api.readMemo({ id: memo1 })
  assert.match(memoDetail.markdown, /Anthropic/)

  const tagList = await api.listMemoTags()
  assert.ok(tagList.items.some((t) => t.tag === "AI" && t.count === 1))

  // 5. executeTool dispatcher
  const toolOk = await api.executeTool("search_notes", { title: "冲突排查" })
  assert.equal(toolOk.ok, true)
  assert.equal((toolOk as any).data.items[0].id, noteB)

  const toolUnknown = await api.executeTool("non_existent_tool", {})
  assert.equal(toolUnknown.ok, false)

  // 6. Helpers
  assert.ok(fuzzyScore("桌面三栏阅读与写作体验笔记", "三栏笔记") > 0)
  assert.ok(parseTimeBoundary("2026-11-29", true)! > parseTimeBoundary("2026-11-29", false)!)
})

test("AI endpoint resolution supports OpenAI-compatible and Anthropic Base URLs", () => {
  assert.equal(resolveOpenAiEndpoint("https://api.openai.com"), "https://api.openai.com/v1/chat/completions")
  assert.equal(resolveOpenAiEndpoint("https://api.openai.com/v1/"), "https://api.openai.com/v1/chat/completions")
  assert.equal(resolveOpenAiEndpoint("https://proxy.example.com/v1/chat/completions"), "https://proxy.example.com/v1/chat/completions")

  assert.equal(resolveAnthropicEndpoint("https://api.anthropic.com"), "https://api.anthropic.com/v1/messages")
  assert.equal(resolveAnthropicEndpoint("https://api.anthropic.com/v1/"), "https://api.anthropic.com/v1/messages")
  assert.equal(resolveAnthropicEndpoint("https://proxy.example.com/v1/messages"), "https://proxy.example.com/v1/messages")
})

test("stdio MCP 默认只读，显式启用写入后仅更新迁移目标库", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js")
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js")
  const { mkdtemp, readFile, rm, mkdir, writeFile } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { fileURLToPath } = await import("node:url")
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const dir = await mkdtemp(join(tmpdir(), "yuji-mcp-"))
  const path = join(dir, "shiye.db")
  const client = new Client({ name: "test-client", version: "1" })
  try {
    const db = createMemoryDb()
    await initializeDatabase(db)
    const repo = new DocumentRepository(db)
    const id = await repo.create("note", "inbox", "MCP 验证", docEnvelope("小节", "独立数据库"))
    const memoId = await repo.create("memo", null, "小记验证", docEnvelope("小记", "只读测试"))
    await db.runAsync("VACUUM INTO ?", path)
    const before = await readFile(path)
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [join(root, "node_modules/tsx/dist/cli.mjs"), join(root, "desktop/mcp/stdio.ts")],
      cwd: dir, env: { YUMO_DATA_DIR: dir },
    }))
    const { tools } = await client.listTools()
    assert.equal(tools.length, 7)
    assert.ok(tools.every(tool => tool.annotations?.readOnlyHint))
    const call = (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args })
    const search = await call("search_notes", { query: "独立数据库" })
    assert.match(JSON.stringify(search.content), /MCP 验证/)
    const note = await call("read_note", { id })
    assert.match(JSON.stringify(note.content), /独立数据库/)
    assert.equal((await call("read_note", { id, version: "published" })).isError, true)
    for (const [name, args] of [
      ["search_libraries", {}], ["read_library", { id: "inbox" }],
      ["search_memos", {}], ["read_memo", { id: memoId }], ["list_memo_tags", {}],
    ] as const) {
      assert.ok(!(await call(name, args)).isError, name)
    }
    assert.equal((await call("delete_note", { id })).isError, true)
    assert.equal((await call("search_notes", { limit: "bad" })).isError, true)
    const moved = join(dir, "浮光笔记数据")
    await mkdir(moved)
    await repo.create("note", "inbox", "切换后的笔记", docEnvelope("新目录", "迁移验证"))
    await db.runAsync("VACUUM INTO ?", join(moved, "shiye.db"))
    await writeFile(join(moved, ".yumo-storage-id"), "fixture")
    await writeFile(join(dir, "storage-location.json"), JSON.stringify({ path: moved, id: "fixture" }))
    assert.match(JSON.stringify((await call("search_notes", { query: "迁移验证" })).content), /切换后的笔记/)
    assert.deepEqual(await readFile(path), before)
    await client.close()
    const writer = new Client({ name: "writer", version: "1" })
    try {
      await writer.connect(new StdioClientTransport({
        command: process.execPath,
        args: [join(root, "node_modules/tsx/dist/cli.mjs"), join(root, "desktop/mcp/stdio.ts")],
        cwd: dir, env: { YUMO_DATA_DIR: dir, YUMO_MCP_WRITE: "1" },
      }))
      const args = { id, expectedRevision: 1, markdown: '## 新增内容\n\n```yuji-bookmark\n{"url":"https://example.org/bookmark","title":"资料"}\n```' }
      assert.ok(!(await writer.callTool({ name: "append_note", arguments: args })).isError)
      assert.equal((await writer.callTool({ name: "append_note", arguments: args })).isError, true)
      const note = await writer.callTool({ name: "read_note", arguments: { id } })
      assert.match(JSON.stringify(note.content), /新增内容/)
      assert.match(JSON.stringify(note.content), /yuji-bookmark/)
      assert.match(JSON.stringify(note.content), /example\.org\/bookmark/)
      assert.deepEqual(await readFile(path), before)
    } finally {
      await writer.close()
    }

    const { accessStore } = await import("../src/services/mcpAccess")
    const local = new DatabaseSync(join(dir, "mcp-access.db"))
    const store = accessStore(createMemoryDb(local))
    const grant = { name: "独立客户端", mode: "read" as const, libraries: ["inbox"], memos: false }
    const issued = await store.issue(grant)
    const scoped = new Client({ name: "scoped", version: "1" })
    try {
      await scoped.connect(new StdioClientTransport({
        command: process.execPath,
        args: [join(root, "node_modules/tsx/dist/cli.mjs"), join(root, "desktop/mcp/stdio.ts")],
        cwd: dir, env: { YUMO_DATA_DIR: dir, YUMO_MCP_KEY: issued.key, YUMO_MCP_WRITE: "1" },
      }))
      const append = () => scoped.callTool({ name: "append_note", arguments: { id, expectedRevision: 2, markdown: "客户端内容" } })
      assert.equal((await scoped.listTools()).tools.length, 4)
      assert.equal((await append()).isError, true)
      await store.edit(issued.id, { ...grant, mode: "write" })
      assert.equal((await scoped.listTools()).tools.length, 7)
      assert.ok(!(await append()).isError)
      await store.revoke(issued.id)
      assert.equal((await scoped.listTools()).tools.length, 0)
      assert.equal((await scoped.callTool({ name: "read_note", arguments: { id } })).isError, true)
      const rows = (await store.recent()).filter(row => row.client === issued.id)
      assert.deepEqual(rows.map(r => r.status), ["success", "denied"])
      assert.equal(rows[0].target, id)
      assert.equal(rows[0].revision, 3)
    } finally {
      await scoped.close()
      local.close()
    }
  } finally {
    await client.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test("both AI protocols call note MCP only when tools are enabled", async t => {
  const { runAiTurn } = await import("../src/services/ai")
  const { knowledgeApi } = await import("../src/services/knowledgeApi")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const isolated = createKnowledgeApi(new DocumentRepository(db))
  const execute = t.mock.method(knowledgeApi, "executeTool", isolated.executeTool)
  const context = { libraryIds: [], noteIds: [] }
  for (const format of ["openai", "anthropic"] as const) {
    const config = { format, enableTools: true, baseUrl: "https://example.invalid", apiKey: "test", model: "test" }
    const anthropic = format === "anthropic"
    const name = "search_notes"
    const request = anthropic
      ? { stop_reason: "tool_use", content: [{ id: "1", type: "tool_use", name, input: {} }] }
      : { choices: [{ message: { tool_calls: [{ id: "1", function: { name, arguments: "{}" } }] } }] }
    let round = 0
    const http = t.mock.method(globalThis, "fetch", async (_, init) => {
      const payload = JSON.parse(init.body)
      if (!config.enableTools) {
        assert.equal(payload.tools, undefined)
        return Response.json(request)
      }
      assert.equal(payload.tools.length, 7)
      if (!round++) return Response.json(request)
      const last = payload.messages.at(-1)
      const response = JSON.parse(anthropic ? last.content[0].content : last.content)
      assert.equal(response.total, 0)
      return Response.json(anthropic ? { content: [{ type: "text", text: "完成" }] } : { choices: [{ message: { content: "完成" } }] })
    })
    const result = await runAiTurn({ config, context, history: [{ id: "q", role: "user", content: "检索笔记", createdAt: 1 }] })
    assert.equal(result.content, "完成")
    assert.equal(result.toolCalls[0].ok, true)
    config.enableTools = false
    await assert.rejects(runAiTurn({ config, context, history: [{ id: "q", role: "user", content: "检索笔记", createdAt: 1 }] }), /已停用/)
    http.mock.restore()
  }
  assert.equal(execute.mock.callCount(), 2)
})

function mockAiCredentials(t: TestContext) {
  let saved = { endpoint: "", key: "" }
  t.mock.method(aiCredentials, "set", async (endpoint: string, key: string) => { saved = { endpoint, key } })
  t.mock.method(aiCredentials, "get", async (endpoint: string) => saved.endpoint === endpoint ? saved.key : "")
}

test("笔记 MCP 开关保留原模型配置，保存模型时不会覆盖刚修改的开关", async t => {
  mockAiCredentials(t)
  const { repo } = await import("../src/services/data")
  const { loadMcpEnabled, saveMcpEnabled, saveAiConfig } = await import("../src/services/ai")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const local = new DocumentRepository(db)
  t.mock.method(repo, "preference", local.preference.bind(local))
  t.mock.method(repo, "setPreference", local.setPreference.bind(local))
  assert.equal(await loadMcpEnabled(), true)
  const config = { format: "openai" as const, model: "test", baseUrl: "https://example.invalid", apiKey: "test", enableTools: true }
  await local.setPreference("aiConfig", config)
  await saveMcpEnabled(false)
  assert.deepEqual(await local.preference("aiConfig", {}), { ...config, enableTools: false })
  await saveAiConfig({ ...config, model: "updated" })
  assert.equal(await loadMcpEnabled(), false)
  await saveMcpEnabled(true)
  const { apiKey, ...metadata } = config
  assert.deepEqual(await local.preference("aiConfig", {}), { ...metadata, model: "updated" })
  assert.equal(await aiCredentials.get(JSON.stringify([config.format, config.baseUrl])), apiKey)
})

test("Streamable HTTP 独立请求可初始化、列出只读工具并查询，拒绝无效消息", async () => {
  const { handleMcpHttp } = await import("../src/services/noteMcpHttp")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const api = createKnowledgeApi(new DocumentRepository(db))
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" }
  const request = (method: string, params: object = {}) => handleMcpHttp({
    id: "test", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }, api)
  const init = await request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } })
  assert.equal(JSON.parse(init.body).result.serverInfo.name, "yuji-notes")
  const list = JSON.parse((await request("tools/list")).body).result.tools
  assert.deepEqual(list.map((t: { name: string }) => t.name), api.tools.map(t => t.name))
  assert.ok(list.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint))
  const result = await request("tools/call", { name: "search_notes", arguments: { query: "test" } })
  assert.equal(JSON.parse(JSON.parse(result.body).result.content[0].text).total, 0)
  assert.equal((await handleMcpHttp({ id: "test", headers, body: "{" }, api)).status, 400)
})

test("AI 接口不预填协议、地址或模型，保留已保存的配置", async t => {
  mockAiCredentials(t)
  const { repo } = await import("../src/services/data")
  const { loadAiConfig, saveAiConfig, testAiConnection } = await import("../src/services/ai")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const local = new DocumentRepository(db)
  t.mock.method(repo, "preference", local.preference.bind(local))
  t.mock.method(repo, "setPreference", local.setPreference.bind(local))
  const blank = await loadAiConfig()
  assert.deepEqual(blank, { format: "", baseUrl: "", model: "", apiKey: "", enableTools: true })
  await assert.rejects(saveAiConfig(blank), /请选择接口协议/)
  await assert.rejects(testAiConnection(blank), /请选择接口协议/)
  for (const format of ["openai", "anthropic"] as const) {
    await local.setPreference("aiConfig", { format })
    assert.deepEqual(await loadAiConfig(), { ...blank, format })
    const saved = { ...blank, format, baseUrl: "https://example.invalid", model: "custom", apiKey: "test" }
    await saveAiConfig(saved)
    assert.deepEqual(await loadAiConfig(), saved)
    await local.setPreference("aiConfig", { ...saved, baseUrl: "https://other.invalid" })
    assert.equal((await loadAiConfig()).apiKey, "")
  }
})

test("笔记标签候选按使用次数汇总，隔离小记和回收站，标签修改不影响正文版本", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const body = docEnvelope("概览", "正文")
  const first = await repo.create("note", "inbox", "第一篇", body)
  const second = await repo.create("note", "inbox", "第二篇", body)
  const memo = await repo.create("memo", null, "小记", body)
  const before = await repo.get(first)
  await repo.metadata(first, { tags: ["工作", "工作", "设计"] })
  await repo.metadata(second, { tags: ["工作"] })
  await repo.metadata(memo, { tags: ["随记"] })
  assert.deepEqual((await repo.documentTags("note")).map(row => ({ ...row })), [{ tag: "工作", count: 2 }, { tag: "设计", count: 1 }])
  assert.deepEqual((await repo.memoTags()).map(row => ({ ...row })), [{ tag: "随记", count: 1 }])
  await repo.metadata(first, { tags: [] })
  assert.equal((await repo.get(first))?.revision, before?.revision)
  assert.deepEqual((await repo.documentTags("note")).map(row => ({ ...row })), [{ tag: "工作", count: 1 }])
  await repo.trashDocument(second)
  assert.deepEqual((await repo.documentTags("note")).map(row => ({ ...row })), [])
})

test("全局搜索可匹配笔记和小记标签，标签模式隔离正文命中并保持分页边界", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const note = await repo.create("note", "inbox", "笔记")
  const memo = await repo.create("memo", null, "小记")
  const text = await repo.create("note", "inbox", "Design")
  const tagged = { query: "design", queryMode: "tags" as const }
  const all = { ...tagged, queryMode: "textOrTags" as const }
  await repo.metadata(note, { tags: ["UI Design", "Design"] })
  await repo.metadata(memo, { tags: ["design稿"] })
  assert.deepEqual(new Set(await repo.ids(all)), new Set([note, memo, text]))
  assert.equal(await repo.count(all), 3)
  assert.equal(await repo.count({ ...tagged, query: "" }), 2)
  const first = await repo.page(tagged, undefined, 1)
  const second = await repo.page(tagged, first.nextCursor, 1)
  assert.deepEqual(new Set([...first.items, ...second.items].map(item => item.id)), new Set([note, memo]))
  await assert.rejects(repo.page(all, first.nextCursor), /分页位置无效/)
  await repo.metadata(note, { tags: ["工作"] })
  assert.deepEqual(await repo.ids(tagged), [memo])
  await repo.setPreference("hiddenData", { documents: [memo] })
  assert.deepEqual(await repo.ids(tagged), [])
  await repo.trashDocument(note)
  assert.deepEqual(await repo.ids({ ...tagged, query: "工作" }), [])
})

test("主页列表按实际时间翻页，先筛知识库和置顶，排除隐藏、删除和小记", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const other = await repo.putLibrary("其他")
  const ids: string[] = []
  for (let i = 0; i < 9; i++) {
    const id = await repo.create("note", i === 0 ? other : "inbox", String(i))
    ids.push(id)
    await db.runAsync("UPDATE documents SET updated_at=?,pinned=? WHERE id=?", i, Number(i < 3), id)
    await db.runAsync("INSERT OR REPLACE INTO recent_views VALUES (?,?)", id, 100 - i)
  }
  const memo = await repo.create("memo", null, "小记")
  await repo.recordView(memo)
  await db.runAsync("UPDATE documents SET deleted_at=10 WHERE id=?", ids[8])
  await repo.setPreference("hiddenData", { documents: [ids[7]], libraries: [] })
  const first = await repo.noteActivityPage("edited", undefined, undefined, 2)
  assert.deepEqual(first.items.map(d=>d.id), [ids[6],ids[5]])
  assert.deepEqual((await repo.noteActivityPage("edited", other)).items.map(d=>d.id), [ids[0]])
  assert.deepEqual((await repo.noteActivityPage("pinned", "inbox")).items.map(d=>d.id), [ids[2],ids[1]])
  await assert.rejects(repo.noteActivityPage("viewed", undefined, first.nextCursor), /分页位置无效/)
  await assert.rejects(repo.noteActivityPage("edited", other, first.nextCursor), /分页位置无效/)
  const viewed = await repo.noteActivityPage("viewed", undefined, undefined, 4)
  assert.equal(viewed.items[0].libraryId, other)
  const more = await repo.noteActivityPage("viewed", undefined, viewed.nextCursor, 4)
  assert.deepEqual([...viewed.items,...more.items].map(d=>d.id), ids.slice(0,7))
  await repo.setPreference("hiddenData", { documents: [ids[7]], libraries: [other] })
  await db.runAsync("UPDATE recent_views SET viewed_at=10")
  const tied = await repo.noteActivityPage("viewed", undefined, undefined, 3)
  const rest = await repo.noteActivityPage("viewed", undefined, tied.nextCursor, 3)
  assert.deepEqual([...tied.items,...rest.items].map(d=>d.id), ids.slice(1,7).sort().reverse())
  assert.equal(rest.nextCursor, undefined)
})

test("小记待办按任务计数，分页、标签、月历和全选按可见小记匹配", async () => {
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const item = (checked: boolean) => ({type:"taskItem", attrs:{checked}, content:[{type:"paragraph"}]})
  const make = async (id: string, time: number, checked = false) => {
    const key = await repo.create("memo", null, id, {
      type: "richtext", schemaVersion: 1, payload: {type:"doc",content:[
        { type: "paragraph", content: [{type:"text",text:"taskItem"}] },
        { type: "taskList", content:[item(true), item(checked), item(checked)] },
      ]}
    })
    await repo.metadata(key, {tags:[id]})
    await db.runAsync("UPDATE documents SET updated_at=? WHERE id=?",time,key)
    return key
  }
  const first = await make("甲",100), last = await make("乙",199)
  const done = await make("完成",200,true), archived = await make("归档",120)
  const hidden = await make("隐藏",120), removed = await make("删除",120)
  await repo.archiveMemos([archived],true)
  await repo.setPreference("hiddenData",{documents:[hidden]})
  await repo.trashDocument(removed)
  const options = {presentation:"memo",pendingTasks:true,memoRange:[100,200],order:"recent",pinnedFirst:true} as const
  assert.equal(await repo.pendingMemoTaskCount(),4)
  assert.deepEqual(await repo.ids(options),[last,first])
  assert.deepEqual((await repo.memoTimes(options)).sort(),[100,199])
  assert.deepEqual((await repo.memoTags(false,true)).map(t=>t.tag).sort(),["甲","乙"].sort())
  assert.deepEqual(await repo.ids({...options,tags:["甲"]}),[first])
  assert.deepEqual(await repo.ids({...options,archived:true}),[archived])
  assert.deepEqual(await repo.ids({...options,pendingTasks:false,memoRange:[200,201]}),[done])
  await db.runAsync("UPDATE documents SET pinned=1 WHERE id=?",first)
  for (const order of ["recent","oldest"] as const) {
    const query = {...options,order}
    const page = await repo.page(query,undefined,1)
    assert.equal(page.items[0].id,first)
    assert.equal((await repo.page(query,page.nextCursor,1)).items[0].id,last)
    await assert.rejects(repo.page({...query,memoRange:[100,201]},page.nextCursor),/分页位置无效/)
  }
})

test("HTTP 写入隔离、Markdown 原生块、版本保护与小记", async () => {
  const { handleMcpHttp } = await import("../src/services/noteMcpHttp")
  const { noteWriter } = await import("../src/services/noteMcpWrite")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const api = createKnowledgeApi(repo)
  let commits = 0
  const writer = noteWriter(db, () => commits++)
  async function call(name: string, args: object, writable = true) {
    const response = await handleMcpHttp({
      id: "fixture", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }, api, writable ? writer : undefined)
    const result = JSON.parse(response.body).result
    if (result.isError) throw Error(result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  await assert.rejects(call("create_library", { name: "拒绝" }, false), /未知/)
  const { id: libraryId } = await call("create_library", { name: "测试" })
  const args = { libraryId, title: "收藏", markdown: "## 来源\n\n- [x] **记录**\n\n[原文](https://example.org)" }
  await assert.rejects(call("create_note", { ...args, markdown: "   " }))
  await assert.rejects(call("create_note", { ...args, publish: true }))
  await assert.rejects(call("create_note", { ...args, libraryId: "invalid" }))
  const { id } = await call("create_note", args)
  const blocks = (await repo.get(id))!.content.payload.content!
  assert.deepEqual(blocks.map(b => b.type), ["heading", "taskList", "paragraph"])
  assert.equal(blocks[1].content![0].attrs!.checked, true)
  assert.equal(await repo.published(id), null)
  await repo.publish(id, 1)
  const append = { id, expectedRevision: 1, markdown: "![图片](file:///no-access)\n\n[坏链接](javascript:alert)" }
  const result = await call("append_note", append)
  assert.equal(result.revision, 2)
  assert.equal(result.warnings.length, 2)
  assert.deepEqual((await repo.get(id))!.content.payload.content!.slice(0, blocks.length), blocks)
  await assert.rejects(call("append_note", append), /版本冲突/)
  await assert.rejects(call("update_memo", { ...append, expectedRevision: 2 }))
  await assert.rejects(call("update_note", { id, markdown: "缺少版本" }))
  await call("update_note", { id, expectedRevision: 2, markdown: "新版" })
  assert.equal((await api.readNote({ id })).markdown, "新版")
  assert.equal((await repo.published(id))!.revision, 1)
  const memo = await call("create_memo", { markdown: "第一条" })
  const read = await call("read_memo", { id: memo.id })
  await call("update_memo", { id: memo.id, expectedRevision: read.revision, markdown: "修改后" })
  assert.equal((await repo.published(memo.id))!.revision, 2)
  assert.equal((await api.readMemo({ id: memo.id })).title, "修改后")
  await db.execAsync("CREATE TRIGGER fail_publish BEFORE INSERT ON published_documents BEGIN SELECT RAISE(ABORT, 'forced'); END")
  await assert.rejects(call("update_memo", { id: memo.id, expectedRevision: 2, markdown: "应回滚" }))
  assert.equal((await repo.get(memo.id))!.revision, 2)
  assert.equal((await api.readMemo({ id: memo.id })).markdown, "修改后")
  await repo.hideExistingData(true)
  await assert.rejects(call("append_note", { ...append, expectedRevision: 3 }))
  assert.equal(commits, 6)
})

test("独立密钥限制目录、检索、按 ID 读写、小记和跨库移动，轮换后旧凭据失效", async () => {
  const { handleMcpHttp } = await import("../src/services/noteMcpHttp")
  const { noteWriter } = await import("../src/services/noteMcpWrite")
  const { accessStore, keyDigest } = await import("../src/services/mcpAccess")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const api = createKnowledgeApi(repo)
  const local = createMemoryDb()
  const store = accessStore(local)
  const library = await repo.putLibrary("不可见库")
  const allowed = await repo.create("note", "inbox", "允许", docEnvelope("来源", "允许"))
  const secret = await repo.create("note", library, "不可见", docEnvelope("保密", "只属于私有库"))
  await repo.publish(secret, 1)
  const memo = await repo.create("memo", null, "小记", docEnvelope("来源", "小记"))
  const grant = { name: "受限", mode: "write" as const, libraries: ["inbox"], memos: false }
  const issued = await store.issue(grant)
  const other = await store.issue({ ...grant, libraries: [], memos: true })
  await assert.rejects(store.issue({ ...grant, libraries: [] }))
  let digest = await keyDigest(issued.key)
  async function call(name: string, args: object = {}) {
    const response = await handleMcpHttp({
      id: "fixture", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }, api, noteWriter(db), { repo, store, transport: "HTTP", resolve: () => store.resolve(digest) })
    const result = JSON.parse(response.body).result
    if (result.isError) throw Error(result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  assert.deepEqual((await call("search_libraries")).items.map((x: any) => x.id), ["inbox"])
  // A malformed out-of-scope envelope must never be decoded, even on a global search.
  await db.runAsync("UPDATE document_contents SET envelope=? WHERE document_id=?", "invalid", secret)
  assert.equal((await call("search_notes", { libraryId: library })).total, 0)
  assert.equal((await call("search_notes", { query: "只属于私有库" })).total, 0)
  assert.equal((await call("search_notes")).total, 1)
  await assert.rejects(call("read_library", { id: library }))
  await assert.rejects(call("read_note", { id: secret, version: "published" }))
  await assert.rejects(call("create_note", { libraryId: library, title: "越权", markdown: "越权" }))
  await assert.rejects(call("create_library", { name: "越权" }))
  await assert.rejects(call("list_memo_tags"))
  await assert.rejects(call("read_memo", { id: memo }))
  await assert.rejects(call("create_memo", { markdown: "越权" }))
  assert.equal((await call("read_note", { id: allowed })).id, allowed)
  await repo.moveDocument(allowed, library)
  await assert.rejects(call("append_note", { id: allowed, expectedRevision: 1, markdown: "越权" }))
  assert.equal((await repo.get(allowed))!.revision, 1)
  await store.edit(issued.id, { ...grant, mode: "create" })
  const created = await call("create_note", { libraryId: "inbox", title: "范围内", markdown: "不要记录正文" })
  await assert.rejects(call("update_note", { id: created.id, expectedRevision: 1, markdown: "越权" }))
  const next = await store.rotate(issued.id)
  await assert.rejects(call("search_notes"), /失效|无效/)
  digest = await keyDigest(next.key)
  assert.equal((await call("search_notes")).total, 1)
  digest = await keyDigest(other.key)
  assert.equal((await call("read_memo", { id: memo })).id, memo)
  await assert.rejects(call("read_note", { id: created.id }))
  const logs = JSON.stringify(await store.recent())
  assert.ok(!logs.includes(issued.key) && !logs.includes("不要记录正文") && !logs.includes("只属于私有库"))
  assert.ok(!JSON.stringify(await local.getAllAsync("SELECT * FROM clients")).includes(next.key))
  assert.equal(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name='audit'"), null)
})

test("MCP 日志限额、翻页、密钥持久化及异常授权拒绝", async () => {
  const { accessStore, keyDigest, allows } = await import("../src/services/mcpAccess")
  const db = createMemoryDb()
  const store = accessStore(db)
  const grant = { name: "测试", mode: "write" as const, libraries: null, memos: false }
  const issued = await store.issue(grant)
  const digest = await keyDigest(issued.key)
  const client = (await accessStore(db).resolve(digest))!
  assert.equal(client.id, issued.id)
  assert.equal(allows(client, "new_tool"), false)
  assert.equal(allows(client, "create_library"), true)
  for (let i = 0; i < 1001; i++) {
    const finish = await store.begin(client, "HTTP", "read_library")
    await finish("success", { library: { id: "库" + i } })
  }
  assert.equal((await db.getFirstAsync<{n:number}>("SELECT COUNT(*) AS n FROM audit"))?.n, 1000)
  const page = await store.recent()
  assert.equal(page.length, 20)
  assert.equal(page[0].target, "库1000")
  assert.equal((await store.recent(page.at(-1)!.id))[0].target, "库980")
  await db.runAsync("UPDATE clients SET grant_json=?", JSON.stringify({ ...grant, mode: "invalid" }))
  await assert.rejects(store.resolve(digest), /无效/)
})

test("内置 AI 双协议仅在开启写入并逐项确认后提交草稿，默认读取客户端始终只读", async t => {
  const { db } = await import("../src/platform/native")
  const { runAiTurn } = await import("../src/services/ai")
  const { loadAiWriteEnabled, saveAiWriteEnabled } = await import("../src/services/aiWrite")
  const { noteMcpClient } = await import("../src/services/noteMcpClient")
  const memory = createMemoryDb()
  await initializeDatabase(memory)
  for (const name of ["getFirstAsync", "getAllAsync", "runAsync", "withExclusiveTransactionAsync"] as const)
    t.mock.method(db, name, memory[name])
  const local = new DocumentRepository(memory)
  assert.equal(await loadAiWriteEnabled(), false)
  const reader = await noteMcpClient()
  assert.equal(reader.tools.length, 7)
  const args = { libraryId: "inbox", title: "笔记", markdown: "## 只在确认框展示" }
  assert.equal((await reader.call("create_note", args)).ok, false)
  await saveAiWriteEnabled(true)
  for (const format of ["openai", "anthropic"] as const) {
    const config = { format, enableTools: true, baseUrl: "https://example.invalid", apiKey: "test", model: "test" }
    const anthropic = format === "anthropic"
    const name = "create_note"
    let round = 0
    const http = t.mock.method(globalThis, "fetch", async (_, init) => {
      const payload = JSON.parse(init.body)
      assert.equal(payload.tools.length, 13)
      if (!round++) return Response.json(anthropic
        ? { stop_reason: "tool_use", content: [{ id: "1", type: "tool_use", name, input: args }] }
        : { choices: [{ message: { tool_calls: [{ id: "1", function: { name, arguments: JSON.stringify(args) } }] } }] })
      const last = payload.messages.at(-1)
      const response = JSON.parse(anthropic ? last.content[0].content : last.content)
      assert.equal(response.revision, 1)
      assert.equal((await local.get(response.id))?.title, "笔记")
      assert.equal(await local.published(response.id), null)
      return Response.json(anthropic ? { content: [{ type: "text", text: "完成" }] } : { choices: [{ message: { content: "完成" } }] })
    })
    const count = await local.count()
    let approvals = 0
    const result = await runAiTurn({
      config, context: { libraryIds: [], noteIds: [] }, history: [{ id: "q", role: "user", content: "新建笔记", createdAt: 1 }],
      approveWrite: async preview => {
        approvals++
        assert.equal(await local.count(), count)
        assert.equal(preview.after, args.markdown)
        assert.equal(preview.library, "收件箱")
        return true
      },
    })
    assert.equal(approvals, 1)
    assert.equal(await local.count(), count + 1)
    assert.ok(result.toolCalls[0].writtenId)
    assert.ok(!JSON.stringify(result.toolCalls).includes(args.markdown))
    http.mock.restore()
  }
  assert.equal((await noteMcpClient()).tools.length, 7)
  const client = await noteMcpClient(async () => { await saveAiWriteEnabled(false); return true })
  assert.equal((await client.call("create_note", args)).ok, false)
  assert.equal(await local.count(), 2)
})

test("内置 AI 取消、停止、非法请求、并发编辑和跨库移动均不能越过预览", async () => {
  const { reviewedWriter } = await import("../src/services/aiWrite")
  const { noteWriter } = await import("../src/services/noteMcpWrite")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const id = await repo.create("note", "inbox", "原名", docEnvelope("标题", "原文"))
  const other = await repo.putLibrary("新位置")
  const args = { id, expectedRevision: 1, markdown: "新正文" }
  const write = noteWriter(db)
  let prompts = 0
  const cancel = reviewedWriter(repo, write, async p => {
    ++prompts
    assert.match(p.before!, /原文/)
    assert.equal(p.title, "原名 → 改名")
    return false
  })
  await assert.rejects(cancel("update_note", { ...args, publish: true }), /无效/)
  await assert.rejects(cancel("update_note", { ...args, title: "改名" }), /取消/)
  await assert.rejects(cancel("create_memo", { markdown: "不能提交" }), /取消/)
  assert.equal(prompts, 1)
  const controller = new AbortController()
  const abort = reviewedWriter(repo, write, async () => { controller.abort(); return true }, controller.signal)
  await assert.rejects(abort("append_note", args), { name: "AbortError" })
  const move = reviewedWriter(repo, write, async () => { await repo.moveDocument(id, other); return true })
  await assert.rejects(move("append_note", args), /不可写/)
  assert.equal((await repo.get(id))?.revision, 1)
  const conflict = reviewedWriter(repo, write, async () => {
    await repo.save(id, 1, "人工修改", docEnvelope("标题", "手动编辑"))
    return true
  })
  await assert.rejects(conflict("update_note", args), /版本冲突/)
  assert.equal((await repo.get(id))?.title, "人工修改")
  assert.equal(await repo.count(), 1)
})

test("HTTP 客户端配置只携带专属密钥，保留自定义端口", async () => {
  const { clientConfig } = await import("../src/services/mcpConfig")
  const base = "http://127.0.0.1:24566/mcp/legacy"
  const url = clientConfig(base, "test-only", "url")
  assert.equal(url, "http://127.0.0.1:24566/mcp/client/test-only")
  assert.equal(clientConfig(base, "test-only", "codex"), '[mcp_servers.yuji-notes]\nurl = "' + url + '"')
  assert.deepEqual(JSON.parse(clientConfig(base, "test-only", "claude")).mcpServers["yuji-notes"], { type: "http", url })
})

test("内置 AI 六项操作逐次展示目标，保留发布稿并按正式小记提交", async () => {
  const { reviewedWriter } = await import("../src/services/aiWrite")
  const { noteWriter } = await import("../src/services/noteMcpWrite")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const seen: import("../src/services/aiWrite").WritePreview[] = []
  const write = reviewedWriter(repo, noteWriter(db), async p => { seen.push(p); return true })
  const library = await write("create_library", { name: "资料", description: "简介" }) as { id: string }
  const note = await write("create_note", { libraryId: library.id, title: "原稿", markdown: "原文" }) as { id: string }
  await repo.publish(note.id, 1)
  await write("append_note", { id: note.id, expectedRevision: 1, markdown: "新段落" })
  await write("update_note", { id: note.id, expectedRevision: 2, title: "定稿", markdown: "新的全文" })
  const memo = await write("create_memo", { markdown: "小记原文" }) as { id: string }
  await write("update_memo", { id: memo.id, expectedRevision: 1, markdown: "小记新版" })
  assert.deepEqual(seen.map(p => p.name), ["create_library", "create_note", "append_note", "update_note", "create_memo", "update_memo"])
  assert.equal(seen[0].after, "简介")
  assert.equal(seen[1].library, "资料")
  assert.equal(seen[2].before, "原文")
  assert.equal(seen[3].before, "原文\n\n新段落")
  assert.equal(seen[3].title, "原稿 → 定稿")
  assert.equal(seen[5].before, "小记原文")
  assert.equal((await repo.published(note.id))?.revision, 1)
  assert.equal((await repo.get(note.id))?.revision, 3)
  assert.equal((await repo.published(memo.id))?.revision, 2)
})

test("浮光笔记 MCP 原生格式写入、回读、替换和追加保留块", async () => {
  const { noteWriter, writeTools } = await import("../src/services/noteMcpWrite")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const repo = new DocumentRepository(db)
  const api = createKnowledgeApi(repo)
  const write = noteWriter(db)
  const url = "https://example.org/a?q=1&b=2"
  const markdown = [
    '```yuji-bookmark', JSON.stringify({ url, title: "参考", summary: "一段摘要" }), '```', '',
    '```yuji-callout green', '**结论**', '```', '',
    '```yuji-fold 参考步骤', '- [x] 已完成', '```', '',
    '```yuji-math', 'x^2', '```', '',
    '[行内链接](https://example.org)', '', '```js', 'const x = 1', '```',
  ].join("\n")
  assert.match(JSON.stringify(writeTools[1].inputSchema), /yuji-bookmark/)
  const result = await write("create_note", { libraryId: "inbox", title: "格式", markdown }) as { id: string, warnings: string[] }
  const { id } = result
  assert.deepEqual(result.warnings, [])
  const blocks = (await repo.get(id))!.content.payload.content!
  assert.deepEqual(blocks.map(b => b.type), ["yuCard", "callout", "fold", "yuCard", "paragraph", "codeBlock"])
  assert.equal(blocks[0].attrs?.kind, "bookmark")
  assert.equal(blocks[0].attrs?.url, url)
  assert.equal(blocks[0].attrs?.detail, "一段摘要")
  assert.equal(blocks[1].attrs?.tone, "green")
  assert.equal(blocks[1].content?.[0].content?.[0].marks?.[0].type, "bold")
  assert.equal(blocks[2].attrs?.label, "参考步骤")
  assert.equal(blocks[2].content?.[0].type, "taskList")
  assert.equal(blocks[3].attrs?.kind, "math")
  const read = await api.readNote({ id })
  assert.equal(read.markdown, markdown)
  await write("update_note", { id, expectedRevision: read.revision, markdown: read.markdown })
  assert.equal((await api.readNote({ id })).markdown, markdown)
  await write("append_note", { id, expectedRevision: 2, markdown: '```yuji-bookmark\n{"url":"https://example.com"}\n```' })
  assert.equal((await repo.get(id))!.content.payload.content!.at(-1)?.attrs?.label, "https://example.com")
  assert.equal(await repo.published(id), null)
})

test("非法原生块保留源码并警告，普通导入不解析专用围栏", async () => {
  const { decodeNoteMarkdown } = await import("../src/services/noteMcpMarkdown")
  const { MarkdownCodec } = await import("../../packages/core/src/domain/MarkdownCodec")
  for (const body of ['{}', 'bad JSON', '{"url":"file:///tmp/a"}', '{"url":"https://user:password@example.org"}',
    '{"url":"javascript:alert(1)"}', '{"url":"https://example.org","summary":42}']) {
    const decoded = await decodeNoteMarkdown('```yuji-bookmark\n' + body + '\n```')
    assert.equal(decoded.report.warnings.length, 1)
    assert.equal(decoded.content.payload.content![0].type, "codeBlock")
    assert.equal(decoded.content.payload.content![0].content![0].text, body)
  }
  const input = '```yuji-callout red\n内容\n```'
  assert.equal((await new MarkdownCodec().decode(input)).content.payload.content![0].type, "codeBlock")
  assert.equal((await decodeNoteMarkdown(input.replace("red", "invalid"))).report.warnings.length, 1)
})

test("桌面 AI 加载配置、保存配置及切换 MCP 不访问系统钥匙串", async t => {
  mockAiCredentials(t)
  const { repo } = await import("../src/services/data")
  const { secrets } = await import("../src/platform/native")
  const { loadAiConfig, saveAiConfig, saveMcpEnabled } = await import("../src/services/ai")
  const db = createMemoryDb()
  await initializeDatabase(db)
  const local = new DocumentRepository(db)
  t.mock.method(repo, "preference", local.preference.bind(local))
  t.mock.method(repo, "setPreference", local.setPreference.bind(local))
  const prior = Object.getOwnPropertyDescriptor(globalThis, "isTauri")
  Object.defineProperty(globalThis, "isTauri", { configurable: true, value: true })
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "isTauri", prior)
    else Reflect.deleteProperty(globalThis, "isTauri")
  })
  const calls = ["get", "set", "remove"].map(method => t.mock.method(secrets, method, async () => null))
  const config = { format: "openai" as const, model: "test", baseUrl: "https://example.invalid", enableTools: true }
  await local.setPreference("aiConfig", config)
  assert.deepEqual(await loadAiConfig(), { ...config, apiKey: "" })
  await saveAiConfig({ ...config, apiKey: "test-only" })
  assert.deepEqual(await local.preference("aiConfig", {}), config)
  assert.equal((await loadAiConfig()).apiKey, "test-only")
  await saveMcpEnabled(false)
  await saveAiConfig({ ...config, apiKey: "" })
  assert.equal((await loadAiConfig()).apiKey, "")
  for (const call of calls) assert.equal(call.mock.callCount(), 0)
})
