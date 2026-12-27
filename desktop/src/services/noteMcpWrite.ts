import type { KnowledgeToolSpec } from "@yumo/core/api/knowledgeApi.ts"
import { canEdit, extractText } from "@yumo/core/domain/document.ts"
import { decodeNoteMarkdown, formatHelp } from "./noteMcpMarkdown.ts"
import type { DatabasePort } from "@yumo/core/ports.ts"
import { serializeDatabaseWrites } from "@yumo/core/storage/databaseWrites.ts"
import { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import { allows, type Grant } from "./mcpAccess.ts"

const text = (maxLength: number) => ({ type: "string", pattern: "\\S", maxLength })
const markdown = { ...text(250_000), description: formatHelp }
const title = text(512)
const target = { id: text(256), expectedRevision: { type: "integer", minimum: 1 }, markdown }

function tool(name: string, description: string, properties: Record<string, unknown>, required = Object.keys(properties)): KnowledgeToolSpec {
  return { name, description, inputSchema: { type: "object", properties, required } }
}

export const writeTools = [
  tool("create_library", "新建知识库，返回 id。请先查重。", { name: title, description: { type: "string", maxLength: 4096 } }, ["name"]),
  tool("create_note", "在指定知识库根目录新建 Markdown 笔记草稿，不发布。", { libraryId: text(256), title, markdown }),
  tool("append_note", "向笔记草稿末尾追加 Markdown，保留原块。expectedRevision 取自 read_note 最新草稿。", target),
  tool("update_note", "用 Markdown 整体替换笔记草稿正文，可同时改标题。会移除原有特殊块，追加请用 append_note。先读取最新 revision。", { ...target, title }, Object.keys(target)),
  tool("create_memo", "直接创建一条正式小记，请先取得用户授权。", { markdown }),
  tool("update_memo", "用 Markdown 整体替换已有小记正文。expectedRevision 取自 read_memo。", target),
]

export class NoteWriteError extends Error {}

export type NoteWriter = (name: string, args: Record<string, unknown>, grant?: Grant) => Promise<object>

// Only called after validation against the registered tool's strict schema.
export function noteWriter(db: DatabasePort, onCommit?: () => void, beforeWrite?: (repo: DocumentRepository) => Promise<void>): NoteWriter {
  const connection = serializeDatabaseWrites(db)
  return async (name, args, grant) => {
    if (grant && !allows(grant, name)) throw new NoteWriteError("未授权执行该操作")
    const decoded = name === "create_library" ? null : await decodeNoteMarkdown(String(args.markdown))
    if (decoded && !canEdit(decoded.content)) throw new NoteWriteError("无法转换为可编辑的正文")
    let result: object = {}
    await connection.withExclusiveTransactionAsync(async tx => {
      const repo = new DocumentRepository(tx)
      await beforeWrite?.(repo)
      if (!decoded) {
        const id = await repo.putLibrary(String(args.name), String(args.description ?? ""))
        result = { id }
        return
      }
      const { content, report } = decoded
      const kind = name.endsWith("_memo") ? "memo" : "note"
      const creating = name === "create_note" || name === "create_memo"
      const doc = creating ? null : await repo.getVisible(String(args.id), kind, grant?.libraries ?? null)
      if (!creating) {
        if (!doc)
          throw new NoteWriteError("目标文档不存在或不可写")
        if (doc.revision !== args.expectedRevision) throw new NoteWriteError("版本冲突，请重新读取最新内容并核对后再写入")
        if (!canEdit(doc.content)) throw new NoteWriteError("不支持修改该文档格式")
      }
      const libraryId = kind === "memo" ? null : doc ? doc.knowledgeBaseId : String(args.libraryId)
      if (kind === "note" && ((grant?.libraries && !grant.libraries.includes(libraryId ?? ""))
          || !(await repo.libraries()).some(lib => lib.id === libraryId)))
        throw new NoteWriteError("知识库不存在或不可写")
      const nextTitle = kind === "memo"
        ? extractText(content.payload).slice(0, 80)
        : typeof args.title === "string" ? args.title.trim() : doc?.title ?? ""
      if (!doc) {
        const id = await repo.create(kind, libraryId, nextTitle, content)
        if (kind === "memo") await repo.publish(id, 1)
        result = { id, revision: 1, ...report }
      } else {
        const next = name === "append_note" ? {
          ...doc.content, payload: { ...doc.content.payload, content: [...(doc.content.payload.content ?? []), ...(content.payload.content ?? [])] },
        } : content
        const revision = await repo.save(doc.id, doc.revision, nextTitle, next)
        if (kind === "memo") await repo.publish(doc.id, revision)
        result = { id: doc.id, revision, ...report }
      }
    })
    onCommit?.()
    return result
  }
}
