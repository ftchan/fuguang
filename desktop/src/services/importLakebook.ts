import { registerFile } from "./attachments"
import { type Attachment, retryTransfer } from "@yumo/sync-core/attachments.ts"
import { invoke } from "@tauri-apps/api/core"
import { open } from "@tauri-apps/plugin-dialog"
import { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import { db } from "../platform/native"
import { beginEditing, changed } from "./data"
import { parseLakebook, lakeContent } from "./lakebook"

interface Resource {
  hash: string
  size: number
  mime: string
}
type Progress = (message: string) => void

async function downloadImages(images: Set<string>, progress: Progress) {
  const queue = [...images]
  const resources = new Map<string, Resource>()
  let done = 0
  const report = () => progress(`正在下载语雀图片 ${done} / ${images.size}`)
  report()
  async function worker() {
    for (let url = queue.pop(); url; url = queue.pop()) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          resources.set(url, await invoke<Resource>("lake_image", { url }))
          break
        } catch {
          // An inaccessible image stays as a link in the note.
        }
      }
      done++
      report()
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  return resources
}

export async function importLakebook(path: string, progress: Progress) {
  progress("正在解析语雀知识库…")
  const bytes = await invoke<ArrayBuffer>("read_lakebook", { path })
  const book = await parseLakebook(new Uint8Array(bytes)).catch((e) => {
    throw new Error(
      e instanceof Error && /^[\u4e00-\u9fff]/.test(e.message)
        ? `无法解析 Lakebook：${e.message}`
        : "无法解析 Lakebook，请检查文件是否完整。",
    )
  })
  const name =
    book.name ||
    path
      .split(/[\\/]/)
      .pop()!
      .replace(/\.lakebook$/i, "")
      .trim() ||
    "语雀知识库"
  const resources = await downloadImages(book.images, progress)
  const attachments = new Map<string, Attachment>()
  const failures = new Set<string>()
  let processed = 0
  for (const [url, info] of book.files) {
    progress(`正在下载附件 ${++processed} / ${book.files.size}`)
    try {
      attachments.set(
        url,
        await retryTransfer(() => invoke<Attachment>("import_attachment", { url, size: info.size })),
      )
    } catch {
      failures.add(info.name)
    }
  }
  const total = book.entries.filter((e) => e.page).length
  let count = 0
  progress("正在保存知识库…")
  await db.withExclusiveTransactionAsync(async (tx) => {
    const repo = new DocumentRepository(tx)
    const library = await repo.putLibrary(name)
    for (const file of attachments.values()) await registerFile(tx, file)
    const groups = new Map<string, string>()
    const assets = new Map<string, string>()
    for (const [url, { hash, mime, size }] of resources) {
      await tx.runAsync(
        "INSERT INTO assets(id,hash,mime,size,relative_path,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(hash) DO NOTHING",
        crypto.randomUUID(),
        hash,
        mime,
        size,
        "assets/" + hash,
        Date.now(),
      )
      const row = await tx.getFirstAsync<{ id: string }>("SELECT id FROM assets WHERE hash=?", hash)
      assets.set(url, row!.id)
    }
    for (const [position, { key, title, parent, page }] of book.entries.entries()) {
      const parentId = parent ? groups.get(parent)! : null
      if (!page) {
        const id = await repo.createGroup(library, title, parentId)
        groups.set(key, id)
        await tx.runAsync("UPDATE directory_entries SET position=? WHERE id=?", position, id)
        continue
      }
      const { doc, body, draft } = page
      const published = !!doc.published_at
      const id = await repo.create(
        "note",
        library,
        title,
        lakeContent(!published && draft ? draft : body, assets, attachments),
        page.id,
      )
      await tx.runAsync(
        "UPDATE directory_entries SET parent_id=?,position=? WHERE document_id=?",
        parentId,
        position,
        id,
      )
      if (published) {
        await repo.publish(id, 1)
        await tx.runAsync(
          "UPDATE published_documents SET updated_at=? WHERE document_id=?",
          Date.parse(doc.published_at!) || Date.now(),
          id,
        )
        if (draft) await repo.save(id, 1, title, lakeContent(draft, assets, attachments))
      }
      await tx.runAsync(
        "UPDATE documents SET created_at=?,updated_at=? WHERE id=?",
        Date.parse(doc.created_at ?? "") || Date.now(),
        Date.parse(doc.updated_at ?? "") || Date.now(),
        id,
      )
      progress(`正在保存笔记 ${++count} / ${total}`)
    }
  })
  changed()
  const failed = book.images.size - resources.size
  const warnings = book.entries.flatMap(
    (e) => e.page?.warnings.map((message) => ({ title: e.title, message, id: e.page!.id })) ?? [],
  )
  return {
    warnings,
    failures: [...failures],
    summary:
      `已导入「${name}」共 ${count} 篇笔记，已下载 ${resources.size} 张图片` +
      (failed ? `，${failed} 张下载失败，已保留链接` : "") +
      (book.files.size ? `，附件下载成功 ${attachments.size} / ${book.files.size}` : ""),
  }
}

let importing = false
export async function chooseLakebook(progress: Progress) {
  if (importing) throw new Error("已有知识库正在导入，请稍候")
  importing = true
  const finish = beginEditing()
  try {
    const path = await open({
      multiple: false,
      filters: [{ name: "语雀知识库", extensions: ["lakebook"] }],
    })
    if (path) return await importLakebook(path, progress)
  } finally {
    finish()
    importing = false
    progress("")
  }
}
