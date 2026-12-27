import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate"
import { canEdit, type ContentNode, type DirectoryEntry } from "@yumo/core/domain/document.ts"
import { MarkdownCodec } from "@yumo/core/domain/MarkdownCodec.ts"
import { readableHtml } from "@yumo/core/domain/ReadableExport.ts"
import type { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import { fileVerifier, partSize, type Attachment } from "./attachments"
import { hashBytes } from "./S3Provider"

export type BatchFormat = "md" | "html"
type Output = {
  write(bytes: Uint8Array): Promise<void>
  image(path: string): Promise<Uint8Array | null>
  part(hash: string, size: number): Promise<Uint8Array>
  progress(text: string): void
}
export function safeName(value: string) {
  let name = value
    .normalize("NFC")
    .replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, "_")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = "_" + name
  return (
    Array.from(name)
      .slice(0, 55)
      .join("")
      .replace(/[. ]+$/g, "") || "未命名"
  )
}

function relative(from: string, target: string) {
  const dirs = from.split("/").slice(0, -1),
    parts = target.split("/")
  while (dirs.length && dirs[0] === parts[0]) {
    dirs.shift()
    parts.shift()
  }
  return (
    "../".repeat(dirs.length) +
    parts.map((s) => encodeURIComponent(s).replace(/\(/g, "%28").replace(/\)/g, "%29")).join("/")
  )
}

// Reserve all paths before rendering, including forward references and empty directories.
async function plan(repo: DocumentRepository, ids: string[] | null, format: BatchFormat) {
  const libraries = (await repo.libraries()).filter((l) => !ids || ids.includes(l.id))
  if (!libraries.length || (ids && new Set(ids).size !== libraries.length))
    throw Error("请选择可用的知识库")
  const used = new Set<string>(),
    folders: string[] = [],
    notes = new Map<string, string>()
  function reserve(parent: string, base: string, ext = "") {
    let i = 1,
      path: string
    do {
      path = parent + safeName(base) + (i === 1 ? "" : " (" + i + ")") + ext
      i++
    } while (used.has(path.toLowerCase()))
    used.add(path.toLowerCase())
    return path
  }
  function folder(parent: string, name: string) {
    const path = reserve(parent, name) + "/"
    folders.push(path)
    return path
  }
  reserve("", "目录", ".txt")
  reserve("", "转换报告", ".txt")
  const index: string[] = [],
    roots = new Map<string, string>()
  for (const lib of libraries) {
    const root = folder("", lib.name)
    index.push(root)
    roots.set(lib.id, root)
    const visible = new Set(await repo.ids({ libraryId: lib.id, presentation: "note" }))
    const children = new Map<string | null, DirectoryEntry[]>()
    const rows = await repo.directory(lib.id)
    for (const row of rows) {
      const list = children.get(row.parentId) ?? []
      list.push(row)
      children.set(row.parentId, list)
    }
    // Traverse in the same pinned/sibling order as the catalog, without recursion.
    const pending = (children.get(null) ?? []).map((row) => ({ row, dir: root })).reverse()
    let seen = 0
    while (pending.length) {
      const { row, dir } = pending.pop()!
      seen++
      if (row.documentId) {
        if (!visible.delete(row.documentId)) continue
        const path = reserve(dir, row.name || "无标题笔记", "." + format)
        notes.set(row.documentId, path)
        index.push(path)
      } else {
        const path = folder(dir, row.name)
        if (path.length > 4096) throw Error("知识库目录过深，请缩短目录后重试")
        index.push(path)
        const nested = children.get(row.id) ?? []
        for (let i = nested.length - 1; i >= 0; i--) pending.push({ row: nested[i], dir: path })
      }
    }
    if (seen !== rows.length || visible.size) throw Error("知识库目录不完整，请检查「" + lib.name + "」")
  }
  const assetDirs = new Map(Array.from(roots.values()).map((root) => [root, reserve(root, "资源") + "/"]))
  return { libraries, folders, notes, index, reserve, assetDirs, roots }
}

export async function exportLibraries(
  repo: DocumentRepository,
  ids: string[] | null,
  format: BatchFormat,
  out: Output,
) {
  const { libraries, folders, notes, index, reserve, assetDirs, roots } = await plan(repo, ids, format)
  let failure: Error | undefined,
    complete = false,
    total = 0,
    count = 0
  const chunks: Uint8Array[] = []
  const zip = new Zip((error, data, done) => {
    if (error) {
      failure = error
      return
    }
    total += data.length
    if (total >= 0xffffffff) failure = Error("已超过标准 ZIP 容量，请分批导出")
    else chunks.push(data)
    complete = done
  })
  async function flush() {
    if (failure) throw failure
    if (!chunks.length) return
    const bytes = new Uint8Array(chunks.reduce((n, b) => n + b.length, 0))
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    chunks.length = 0
    await out.write(bytes)
  }
  function start(name: string, compress = false) {
    if (++count >= 65535 || strToU8(name).length > 65535)
      throw Error("已超过标准 ZIP 的文件数或路径长度限制，请分批导出")
    const entry = compress ? new ZipDeflate(name, { level: 1 }) : new ZipPassThrough(name)
    zip.add(entry)
    return entry
  }
  async function write(name: string, content: string | Uint8Array) {
    const entry = start(name, typeof content === "string" && !name.endsWith("/"))
    const bytes = typeof content === "string" ? strToU8(content) : content
    for (let offset = 0; offset < bytes.length; offset += 1048576) {
      entry.push(bytes.subarray(offset, offset + 1048576), false)
      await flush()
    }
    entry.push(new Uint8Array(), true)
    await flush()
  }
  const codec = new MarkdownCodec(),
    resources = new Map<string, string>()
  const warnings: string[] = []
  let done = 0
  try {
    for (const folder of folders) await write(folder, "")
    for (const [id, path] of notes) {
      const doc = await repo.get(id)
      const root = path.split("/")[0] + "/"
      if (!doc || doc.deletedAt || roots.get(doc.knowledgeBaseId ?? "") !== root)
        throw Error("笔记已变动，请重新导出")
      const prefix = "正在导出 " + ++done + " / " + notes.size
      out.progress(prefix + " · " + doc.title)
      const images: Record<string, string> = Object.create(null),
        cards = new Map<ContentNode, string>()
      const allowed = new Set<string>()
      const link = (target: string) => {
        const href = relative(path, target)
        allowed.add(href)
        return href
      }
      const stack = [doc.content.payload]
      while (stack.length) {
        const node = stack.pop()!
        if (Array.isArray(node?.content)) for (const child of node.content) stack.push(child)
        const asset = node?.attrs?.assetId
        if (typeof asset === "string" && !images[asset]) {
          const row = await repo.db.getFirstAsync<{ hash: string; mime: string; relative_path: string }>(
            "SELECT hash,mime,relative_path FROM assets WHERE id=?",
            asset,
          )
          if (!row || !/^[a-f0-9]{64}$/.test(row.hash) || row.relative_path !== "assets/" + row.hash)
            throw Error(path + " 的图片索引无效")
          const key = root + "image:" + row.hash
          let target = resources.get(key)
          if (!target) {
            const bytes = await out.image(row.relative_path)
            if (!bytes || hashBytes(bytes) !== row.hash)
              throw Error(path + " 的图片缺失或损坏，请先同步后重试")
            const ext =
              (
                {
                  "image/jpeg": "jpg",
                  "image/png": "png",
                  "image/gif": "gif",
                  "image/webp": "webp",
                  "image/avif": "avif",
                } as Record<string, string>
              )[row.mime] || "bin"
            target = reserve(assetDirs.get(root)! + "图片/", row.hash.slice(0, 24), "." + ext)
            await write(target, bytes)
            resources.set(key, target)
          }
          images[asset] = link(target)
        }
        if (node?.type !== "yuCard") continue
        if (!node.attrs?.file) {
          if (
            ["preview", "file", "localdoc", "video", "audio", "thirdparty", "media"].includes(
              String(node.attrs?.kind),
            )
          )
            warnings.push(
              path + " · " + String(node.attrs?.label || "外部资源") + " 仅有来源或描述，未包含原件",
            )
          continue
        }
        const file = node.attrs.file as Attachment,
          verify = fileVerifier(file)
        const label = String(node.attrs.label || "附件"),
          ext = label.match(/\.[a-z0-9]{1,12}$/i)?.[0] || ""
        const key = root + "file:" + file.hash
        let target = resources.get(key)
        if (!target) {
          target = reserve(assetDirs.get(root)! + "附件/", label.slice(0, label.length - ext.length), ext)
          const entry = start(target)
          try {
            for (const [i, hash] of file.parts.entries()) {
              out.progress(prefix + " · " + label + " " + (i + 1) + " / " + file.parts.length)
              entry.push(verify.append(await out.part(hash, partSize(file, i))), false)
              await flush()
            }
            verify.finish()
          } catch (e) {
            throw Error(
              path + " 的附件「" + label + "」导出失败，" + (e instanceof Error ? e.message : String(e)),
            )
          }
          entry.push(new Uint8Array(), true)
          await flush()
          resources.set(key, target)
        }
        cards.set(node, link(target))
      }
      const links = {
        allowed,
        attachment: (node: ContentNode) => cards.get(node),
        document: (id: string) => {
          const to = notes.get(id)
          return to ? link(to) : undefined
        },
      }
      if (!canEdit(doc.content)) {
        const raw = reserve(path.slice(0, path.lastIndexOf("/") + 1), doc.title, ".json")
        await write(raw, JSON.stringify(doc.content))
        await write(
          path,
          format === "md"
            ? "[原始 JSON](" + link(raw) + ")"
            : '<meta charset="utf-8"><a href="' + link(raw) + '">原始 JSON</a>',
        )
        warnings.push(path + "：未知格式，已保留 JSON")
      } else if (format === "html") {
        const result = readableHtml([doc], images, links)
        await write(path, result.html)
        warnings.push(...result.warnings.map((w) => path + " · " + w))
      } else {
        const result = codec.encode(doc.content, (id) => images[id], links)
        await write(path, result.markdown)
        warnings.push(...result.report.warnings.map((w) => path + " · " + w))
      }
    }
    await write("目录.txt", index.join("\n"))
    if (warnings.length) await write("转换报告.txt", warnings.join("\n"))
    zip.end()
    await flush()
    if (!complete) throw Error("导出包未写入完成")
    return { count: notes.size, libraries: libraries.length, resources: resources.size, warnings }
  } finally {
    zip.terminate()
  }
}
