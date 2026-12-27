import { databasePartReferences, detachUnusedParts } from "@yumo/sync-core/attachmentCleanup.ts"
import { Directory, File, FileMode, Paths } from "expo-file-system"
import { randomUUID } from "expo-crypto"
import * as Sharing from "expo-sharing"
import {
  fileVerifier,
  partSize,
  partMime,
  downloadAsset,
  type Attachment,
} from "@yumo/sync-core/attachments.ts"
import { syncStateKey } from "@yumo/sync-core/syncState.ts"
import { hashBytes } from "@yumo/sync-core/S3Provider.ts"
import { SQLiteSyncStore } from "../sync/SQLiteSyncStore"
import { createProvider, loadConfiguration, useSyncRuntime } from "../sync/SyncService"
import type { DocumentRepository } from "./DocumentRepository"

async function source(repo: DocumentRepository) {
  const kind = await repo.selectedSync()
  if (!kind) throw Error("本机缺少附件，请先配置原同步服务")
  const { configuration, credentials } = await loadConfiguration(repo, kind)
  if (!configuration || !credentials) throw Error("请先配置原同步服务")
  const target = await repo.preference("syncActiveTarget", "")
  const legacy = createProvider(configuration, credentials)
  const key = syncStateKey(configuration.target, legacy)
  if (target !== key && target !== key + ":objects-v3") throw Error("请先在当前设备完成一次同步")
  const provider = target === key ? legacy : createProvider(configuration, credentials, undefined, true)
  const base = await repo.preference<Record<string, string>>("syncBase:" + target, {})
  return { provider, base, store: new SQLiteSyncStore(repo, target) }
}

export function mobilePartReader(repo: DocumentRepository, fetchMissing = true) {
  let remote: ReturnType<typeof source> | undefined
  return async (hash: string, size: number) => {
    if (!/^[a-f0-9]{64}$/.test(hash) || size < 7 || size > 1048582) throw Error("附件索引无效")
    const part = new File(Paths.document, "assets/" + hash)
    if (part.exists) {
      const bytes = await part.bytes()
      if (bytes.length === size && hashBytes(bytes) === hash) return bytes
    }
    if (!fetchMissing) throw Error("本机缺少附件，请联网执行一次完整备份")
    const { provider, base, store } = await (remote ??= source(repo))
    if (!base["asset/" + hash]) throw Error("当前同步位置没有这个附件，请先同步")
    const bytes = await downloadAsset(provider, hash)
    if (bytes.length !== size) throw Error("附件大小校验失败")
    await store.stageAsset(hash, bytes)
    return bytes
  }
}

export async function shareAttachment(
  repo: DocumentRepository,
  { file, label }: { file: Attachment; label: string },
) {
  const verifier = fileVerifier(file)
  if (!(await Sharing.isAvailableAsync())) throw Error("此设备不支持系统分享")
  const name =
    String(label)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .replace(/^\.+/, "") || "附件"
  const dir = new Directory(Paths.cache, randomUUID())
  dir.create()
  try {
    const out = new File(dir, name)
    await out.write(new Uint8Array())
    const handle = out.open(FileMode.Truncate)
    try {
      const read = mobilePartReader(repo)
      for (const [i, hash] of file.parts.entries()) {
        const row = await repo.db.getFirstAsync(
          "SELECT hash FROM assets WHERE hash=? AND mime=? AND size=?",
          hash,
          partMime,
          partSize(file, i),
        )
        if (!row) throw Error("请先同步附件信息")
        await handle.writeBytes(verifier.append(await read(hash, partSize(file, i))))
      }
      verifier.finish()
    } finally {
      handle.close()
    }
    await Sharing.shareAsync(out.uri, { dialogTitle: "保存附件" })
  } finally {
    if (dir.exists) dir.delete()
  }
}

export async function emptyTrashWithAttachments(
  repo: DocumentRepository,
  documents: string[],
  libraries: string[],
) {
  const before = await databasePartReferences(repo.db)
  await repo.emptyTrash(documents, libraries)
  if (useSyncRuntime.getState().running) return false
  try {
    for (const hash of await detachUnusedParts(repo.db, before)) {
      const part = new File(Paths.document, "assets/" + hash)
      if (part.exists) part.delete()
    }
    return true
  } catch {
    return false
  }
}
