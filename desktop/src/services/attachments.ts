import { databasePartReferences, detachUnusedParts } from "@yumo/sync-core/attachmentCleanup.ts"
import { invoke } from "@tauri-apps/api/core"
import { open } from "@tauri-apps/plugin-dialog"
import type { DatabasePort } from "@yumo/core/ports.ts"
import {
  fileVerifier,
  downloadAsset,
  partMime,
  partSize,
  validateFile,
  type Attachment,
} from "@yumo/sync-core/attachments.ts"
import { hashBytes } from "@yumo/sync-core/S3Provider.ts"
import { syncStateKey } from "@yumo/sync-core/syncState.ts"
import { db, files, removeFile } from "../platform/native"
import { repo } from "./data"
import { loadSync, provider, syncInProgress } from "./sync"
import { requireStableStorage } from "./storageMigration"

export async function registerFile(tx: DatabasePort, file: Attachment) {
  validateFile(file)
  for (const [i, hash] of file.parts.entries()) {
    await tx.runAsync(
      "INSERT INTO assets(id,hash,mime,size,relative_path,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(hash) DO NOTHING",
      hash,
      hash,
      partMime,
      partSize(file, i),
      "assets/" + hash,
      Date.now(),
    )
  }
}

export async function pickAttachment() {
  const path = await open({ multiple: false, title: "选择附件（最多 128 MB）" })
  if (!path) return
  requireStableStorage()
  const file = await invoke<Attachment>("import_attachment", { path })
  await db.withExclusiveTransactionAsync((tx) => registerFile(tx, file))
  return { kind: "file", label: path.split(/[\\/]/).pop(), detail: "本地附件", file }
}

async function remoteForParts() {
  const kind = await repo.selectedSync()
  if (!kind) throw new Error("本机没有完整附件，请先连接原同步服务")
  const { configuration, credentials } = await loadSync(kind)
  if (!configuration || !credentials) throw new Error("请先配置原同步服务")
  const remote = provider(configuration, credentials)
  const target = await repo.preference("syncActiveTarget", "")
  const key = syncStateKey(configuration.target, remote)
  if (target !== key && target !== key + ":objects-v3") throw new Error("请先在当前设备完成一次同步")
  const base = await repo.preference<Record<string, string>>("syncBase:" + target, {})
  return { base, remote: target === key ? remote : provider(configuration, credentials, undefined, true) }
}

const inflight = new Map<string, Promise<Uint8Array>>()
export async function readPart(
  hash: string,
  size: number,
  remote: () => ReturnType<typeof remoteForParts>,
) {
  if (!/^[a-f0-9]{64}$/.test(hash) || size < 7 || size > 1048582) throw new Error("附件索引异常")
  const path = "assets/" + hash
  const local = await files.read(path)
  if (local?.length === size && hashBytes(local) === hash) return local
  const existing = inflight.get(hash)
  if (existing) return existing
  const job = (async () => {
    const source = await remote()
    if (!source.base["asset/" + hash]) throw new Error("当前同步位置没有这个附件，请先同步")
    const bytes = await downloadAsset(source.remote, hash)
    if (bytes.length !== size) throw new Error("附件大小校验失败")
    await files.writeAtomic(path, bytes)
    return bytes
  })().finally(() => inflight.delete(hash))
  inflight.set(hash, job)
  return job
}

export function partReader() {
  let remote: ReturnType<typeof remoteForParts> | undefined
  return (hash: string, size: number) => readPart(hash, size, () => (remote ??= remoteForParts()))
}

export async function attachmentBytes(
  file: Attachment,
  progress: (message: string) => void,
  preview = true,
  signal?: AbortSignal,
) {
  const verifier = fileVerifier(file)
  const data = new Uint8Array(preview ? file.size : 0),
    read = partReader()
  let offset = 0
  for (const [index, hash] of file.parts.entries()) {
    if (signal?.aborted) throw Error("已取消读取")
    progress("读取并校验附件 " + (index + 1) + " / " + file.parts.length)
    const raw = verifier.append(await read(hash, partSize(file, index)))
    if (preview) data.set(raw, offset)
    offset += raw.length
  }
  verifier.finish()
  return data
}

export async function referencedParts(tx: DatabasePort) {
  const used = await databasePartReferences(tx)
  if (typeof localStorage !== "undefined")
    for (const key of Object.keys(localStorage))
      if (/draft|memo-edit/.test(key))
        for (const hash of localStorage.getItem(key)?.match(/[a-f0-9]{64}/g) ?? []) used.add(hash)
  return used
}

export async function reclaimRemovedParts(before: Set<string>) {
  if (syncInProgress() || !before.size) return
  requireStableStorage()
  const removed = await detachUnusedParts(db, before, referencedParts, (hash) => inflight.has(hash))
  for (const hash of removed) await removeFile("assets/" + hash)
}
