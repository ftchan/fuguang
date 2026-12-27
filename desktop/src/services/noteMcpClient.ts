import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { createNoteServer, validator } from "./noteMcp"
import { knowledgeApi } from "./knowledgeApi"
import { aiWriteTools, reviewedWriter, writePreference, isWriteTool, type ApproveWrite } from "./aiWrite"
import { NoteWriteError, noteWriter } from "./noteMcpWrite"
import { changed, repo } from "./data"

async function connect() {
  const [local, remote] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "yuji-ai", version: "0.1.0" }, { jsonSchemaValidator: validator })
  await createNoteServer(knowledgeApi).connect(remote)
  await client.connect(local)
  const { tools } = await client.listTools()
  return {
    tools,
    async call(name: string, args: Record<string, unknown>) {
      try {
        const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }))
        const item = result.content[0]
        if (item?.type !== "text") throw new Error("笔记 MCP 未返回文本")
        if (result.isError) return { ok: false as const, error: item.text }
        return { ok: true as const, data: JSON.parse(item.text) as unknown }
      } catch (error) {
        return { ok: false as const, error: String(error) }
      }
    },
  }
}

let connection: ReturnType<typeof connect> | undefined
export async function noteMcpClient(approve?: ApproveWrite, signal?: AbortSignal) {
  const reader = await (connection ??= connect().catch(error => {
    connection = undefined
    throw error
  }))
  if (!approve) return reader
  const writer = noteWriter(repo.db, changed, async tx => {
    const config = await tx.preference<{ enableTools?: boolean }>("aiConfig", {})
    if (config.enableTools === false || await tx.preference<boolean>(writePreference, false) !== true)
      throw new NoteWriteError("内置 AI 写入权限已关闭")
    signal?.throwIfAborted()
  })
  const write = reviewedWriter(repo, writer, approve, signal)
  return {
    tools: [...reader.tools, ...aiWriteTools],
    async call(name: string, args: Record<string, unknown>) {
      if (!isWriteTool(name)) return reader.call(name, args)
      try {
        return { ok: true as const, data: await write(name, args) }
      } catch (error) {
        signal?.throwIfAborted()
        return { ok: false as const, error: error instanceof NoteWriteError ? error.message : "写入失败，请重新核对目标和版本" }
      }
    },
  }
}
