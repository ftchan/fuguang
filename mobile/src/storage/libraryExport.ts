import { File, FileMode, Paths } from "expo-file-system"
import * as Sharing from "expo-sharing"
import { exportLibraries, type BatchFormat } from "@yumo/sync-core/libraryExport.ts"
import { beginEditing } from "../editor/editingActivity"
import { mobilePartReader } from "./attachments"
import type { DocumentRepository } from "./DocumentRepository"

export async function shareLibraries(
  repo: DocumentRepository,
  ids: string[] | null,
  format: BatchFormat,
  progress: (text: string) => void,
) {
  if (!(await Sharing.isAvailableAsync())) throw Error("此设备不支持系统分享")
  const target = new File(Paths.cache, (ids ? "所选知识库" : "全部知识库") + "-" + Date.now() + ".zip")
  const release = beginEditing()
  try {
    progress("正在整理知识库目录…")
    await target.write(new Uint8Array())
    const handle = target.open(FileMode.Truncate)
    let result
    try {
      result = await exportLibraries(repo, ids, format, {
        part: mobilePartReader(repo),
        progress,
        async image(path) {
          const file = new File(Paths.document, path)
          return file.exists ? file.bytes() : null
        },
        async write(bytes) {
          await handle.writeBytes(bytes)
        },
      })
    } finally {
      handle.close()
    }
    await Sharing.shareAsync(target.uri, { mimeType: "application/zip", dialogTitle: "导出知识库" })
    return result
  } finally {
    release()
    progress("")
    if (target.exists) target.delete()
  }
}
