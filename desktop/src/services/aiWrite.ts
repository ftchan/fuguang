import { contentNodeToMarkdown } from "@yumo/core/api/knowledgeApi.ts"
import { canEdit } from "@yumo/core/domain/document.ts"
import type { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import { repo } from "./data"
import { NoteWriteError, writeTools, type NoteWriter } from "./noteMcpWrite"

export const writePreference = "aiWriteWithConfirmation"
export const loadAiWriteEnabled = async () => (await repo.preference<boolean>(writePreference, false)) === true
export const saveAiWriteEnabled = (enabled: boolean) => repo.setPreference(writePreference, enabled)

export interface WritePreview {
  name: string
  library?: string
  title: string
  id?: string
  revision?: number
  before?: string
  after: string
}
export type ApproveWrite = (preview: WritePreview) => Promise<boolean>

export const aiWriteTools = writeTools.map(tool => ({
  ...tool, inputSchema: { ...tool.inputSchema, additionalProperties: false },
}))
export const isWriteTool = (name: string) => aiWriteTools.some(tool => tool.name === name)

// A session belongs to one user turn. No approval or writable client is shared across turns.
export function reviewedWriter(source: DocumentRepository, write: NoteWriter, approve: ApproveWrite, signal?: AbortSignal) {
  let cancelled = false
  return async (name: string, args: Record<string, unknown>) => {
    signal?.throwIfAborted()
    if (cancelled) throw new NoteWriteError("用户已取消本轮写入，请停止写入")
    const schema = aiWriteTools.find(tool => tool.name === name)?.inputSchema
    const { validator } = await import("./noteMcp")
    if (!schema || !validator.getValidator(schema as Parameters<typeof validator.getValidator>[0])(args).valid)
      throw new NoteWriteError("写入参数无效，请检查目标、正文和版本号")
    const memo = name.endsWith("_memo")
    const id = typeof args.id === "string" ? args.id : undefined
    const doc = id ? await source.getVisible(id, memo ? "memo" : "note", null) : null
    if (id && (!doc || !canEdit(doc.content))) throw new NoteWriteError("目标文档不存在或不可写")
    if (doc && doc.revision !== args.expectedRevision) throw new NoteWriteError("版本冲突，请重新读取最新内容并核对后再写入")
    const libraryId = doc?.knowledgeBaseId ?? args.libraryId
    const library = libraryId ? (await source.libraries()).find(l => l.id === libraryId) : undefined
    if (libraryId && !library) throw new NoteWriteError("知识库不存在或不可写")
    const preview: WritePreview = {
      name, library: library?.name, id: id ?? library?.id, revision: doc?.revision,
      title: String(args.name ?? args.title ?? doc?.title ?? "新小记").trim(),
      before: doc ? contentNodeToMarkdown(doc.content.payload) : undefined,
      after: String(args.markdown ?? args.description ?? ""),
    }
    if (doc && args.title && args.title !== doc.title) preview.title = (doc.title || "无标题笔记") + " → " + preview.title
    signal?.throwIfAborted()
    const confirmed = await approve(preview)
    signal?.throwIfAborted()
    if (!confirmed) {
      cancelled = true
      throw new NoteWriteError("用户已取消本轮写入，请停止写入")
    }
    // Pin the reviewed library even if a note moves without a revision increment.
    return write(name, args, { name: "内置 AI", mode: "write", libraries: library ? [library.id] : null, memos: memo })
  }
}
