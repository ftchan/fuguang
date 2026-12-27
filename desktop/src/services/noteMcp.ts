import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker"
import { createKnowledgeApi, type KnowledgeApi } from "@yumo/core/api/knowledgeApi.ts"
import type { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import { allows, type AccessStore, type McpClient } from "./mcpAccess.ts"
import { NoteWriteError, writeTools, type NoteWriter } from "./noteMcpWrite.ts"

export const validator = new CfWorkerJsonSchemaValidator()

export interface ExternalAccess {
  store: AccessStore
  repo: DocumentRepository
  transport: "HTTP" | "stdio"
  resolve(): Promise<McpClient | null>
}

export function legacyClient(transport: ExternalAccess["transport"], writable: boolean): McpClient {
  return { id: transport + (writable ? "-write" : "-read"), name: writable ? "兼容读写" : "兼容只读",
    libraries: null, mode: writable ? "write" : "read", memos: true }
}

const failure = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] })
export function createNoteServer(api: KnowledgeApi, write?: NoteWriter, external?: ExternalAccess) {
  const server = new Server({ name: "yuji-notes", version: "0.1.0" }, {
    capabilities: { tools: {} }, jsonSchemaValidator: validator,
  })
  const writes = new Set(write ? writeTools.map(t => t.name) : [])
  const tools = [...api.tools, ...(write ? writeTools : [])].map(tool => ({
    ...tool,
    inputSchema: { ...tool.inputSchema, additionalProperties: false },
    annotations: { readOnlyHint: !writes.has(tool.name), destructiveHint: tool.name.startsWith("update_"), openWorldHint: false },
  }))
  const validators = new Map(tools.map(tool => [tool.name, validator.getValidator(tool.inputSchema as Parameters<typeof validator.getValidator>[0])]))
  // stdio is long-lived. Never cache a grant between listing and calling tools.
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    if (!external) return { tools }
    const client = await external.resolve()
    return { tools: client ? tools.filter(t => allows(client, t.name)) : [] }
  })
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {}
    const validate = validators.get(params.name)
    const client = await external?.resolve()
    if (external && !client) return failure("客户端密钥无效或已撤销")
    const finish = external && client
      ? await external.store.begin(client, external.transport, validate ? params.name : "unknown")
      : undefined
    let status: "success" | "denied" | "failed" = "failed"
    let data: object | undefined
    try {
      if (!validate || (client && !allows(client, params.name))) {
        status = "denied"
        return failure("未知的笔记工具或未授权")
      }
      if (!validate(args).valid) return failure("笔记工具参数不符合要求，请检查参数名称、类型和必填项")
      if (write && writes.has(params.name)) {
        data = await write(params.name, args, client ?? undefined)
      } else {
        const reader = external && client ? createKnowledgeApi(external.repo, client) : api
        const result = await reader.executeTool(params.name, args)
        if (!result.ok) return failure(result.error)
        if (params.name === "read_note" && args.version === "published" &&
            "version" in result.data && result.data.version !== "published") return failure("该笔记暂无发布版本")
        data = result.data
      }
      status = "success"
      return { content: [{ type: "text", text: JSON.stringify(data) }] }
    } catch (error) {
      return failure(error instanceof NoteWriteError ? error.message : "操作失败，请检查数据库状态并重新读取文档")
    } finally {
      // A committed write must never be reported as retryable if only the log update failed.
      await finish?.(status, data).catch(() => console.warn("MCP 操作日志状态更新失败"))
    }
  })
  return server
}
