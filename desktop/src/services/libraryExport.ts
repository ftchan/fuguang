import { invoke } from "@tauri-apps/api/core"
import { save } from "@tauri-apps/plugin-dialog"
import { exportLibraries, safeName, type BatchFormat } from "@yumo/sync-core/libraryExport.ts"
import { files } from "../platform/native"
import { partReader } from "./attachments"
import { beginEditing, flushAll, repo } from "./data"
import { requireStableStorage } from "./storageMigration"

let exporting = false

export async function saveLibraries(
  ids: string[] | null,
  format: BatchFormat,
  progress: (s: string) => void,
) {
  if (exporting) throw Error("已有知识库正在导出")
  exporting = true
  try {
    const lib = ids?.length === 1 ? (await repo.libraries()).find((l) => l.id === ids[0]) : undefined
    const title = lib ? lib.name : ids ? "所选知识库" : "全部知识库"
    const path = await save({
      defaultPath: safeName(title) + "-" + new Date().toISOString().slice(0, 10) + ".zip",
      filters: [{ name: "ZIP 压缩包", extensions: ["zip"] }],
    })
    if (!path) return
    requireStableStorage()
    const release = beginEditing()
    try {
      progress("正在整理知识库目录…")
      await flushAll()
      const id = await invoke<string>("begin_zip", { path })
      const header = new TextEncoder().encode(id)
      try {
        const result = await exportLibraries(repo, ids, format, {
          progress,
          image: (path) => files.read(path),
          part: partReader(),
          async write(bytes) {
            const payload = new Uint8Array(header.length + bytes.length)
            payload.set(header)
            payload.set(bytes, header.length)
            await invoke("append_zip", payload)
          },
        })
        await invoke("finish_zip", { id, commit: true })
        return result
      } catch (error) {
        await invoke("finish_zip", { id, commit: false }).catch(() => {})
        throw error
      }
    } finally {
      release()
    }
  } finally {
    exporting = false
    progress("")
  }
}
