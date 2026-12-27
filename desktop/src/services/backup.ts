import { partMime, verifyBackedUpFiles } from "@yumo/sync-core/attachments.ts"
import { partReader } from "./attachments"
import { isMigrating, requireStableStorage } from "./storageMigration"
import { zip, unzip, strToU8 } from "fflate"
import { initializeDatabase } from "@yumo/core/storage/database.ts"
import {
  readBackupSnapshot,
  replaceBackupSnapshot,
  prepareSerializedDatabase,
} from "@yumo/core/storage/BackupSnapshot.ts"
import { hashBytes } from "@yumo/sync-core/S3Provider.ts"
import { db, files, chooseFile, saveFile, openDatabase, removeFile } from "../platform/native"
import { repo, changed, flushAll } from "./data"
import { clearSyncCredentials, stopSync } from "./sync"
const zipAsync = (entries: Record<string, Uint8Array>) =>
  new Promise<Uint8Array>((resolve, reject) =>
    zip(entries, { level: 3 }, (e, data) => (e ? reject(e) : resolve(data))),
  )
let working = false
export const backupInProgress = () => working
export async function backupBytes(fetchMissing = true) {
  await stopSync()
  await flushAll()
  const entries: Record<string, Uint8Array> = {
    "shiye.db": await db.serializeAsync(),
    "说明.txt": strToU8("浮光笔记完整备份，包含 SQLite 和原始附件。"),
  }
  const read = partReader()
  for (const a of await db.getAllAsync<{ relative_path: string; hash: string; mime: string; size: number }>(
    "SELECT relative_path,hash,mime,size FROM assets",
  )) {
    if (a.relative_path !== `assets/${a.hash}` || !/^[a-f0-9]{64}$/.test(a.hash))
      throw new Error("附件路径无效")
    const data =
      fetchMissing && a.mime === partMime ? await read(a.hash, a.size) : await files.read(a.relative_path)
    if (!data || hashBytes(data) !== a.hash) throw new Error("附件缺失或损坏，未生成不完整备份")
    entries[a.relative_path] = data
  }
  const rows = await db.getAllAsync<{ body: string }>(
    "SELECT envelope body FROM document_contents UNION ALL SELECT envelope FROM published_documents UNION ALL SELECT envelope FROM revisions UNION ALL SELECT content FROM editor_drafts",
  )
  verifyBackedUpFiles(
    rows.map((row) => row.body),
    entries,
    new Set(
      Object.keys(entries)
        .filter((path) => path.startsWith("assets/"))
        .map((path) => path.slice(7)),
    ),
  )
  if (Object.values(entries).reduce((size, item) => size + item.length, 0) > 512 * 1024 * 1024)
    throw Error("解压后备份超过 512 MB，无法生成可恢复的备份")
  const zip = await zipAsync(entries)
  if (zip.length > 256 * 1024 * 1024) throw Error("备份超过 256 MB，无法生成可恢复的备份")
  return zip
}
export async function exportBackup() {
  requireStableStorage()
  if (working) throw new Error("备份任务正在进行")
  working = true
  try {
    const bytes = await backupBytes()
    if (await saveFile(`shiye-${Date.now()}.zip`, bytes)) await repo.setPreference("lastBackup", Date.now())
  } finally {
    working = false
  }
}
export async function restoreBackup() {
  requireStableStorage()
  if (working) throw new Error("备份任务正在进行")
  const picked = await chooseFile(["zip"])
  if (!picked) return false
  requireStableStorage()
  working = true
  let source: Awaited<ReturnType<typeof openDatabase>> | undefined
  const temp = `backups/restore-${crypto.randomUUID()}.db`
  try {
    await stopSync()
    await flushAll()
    if (picked.bytes.length > 256 * 1024 * 1024) throw new Error("备份文件超过 256MB")
    let total = 0
    const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
      unzip(
        picked.bytes,
        {
          filter: (file) => {
            total += file.originalSize
            if (file.originalSize > 512 * 1024 * 1024 || total > 512 * 1024 * 1024) {
              throw new Error("解压后备份过大")
            }
            return file.name === "shiye.db" || /^assets\/[a-f0-9]{64}$/.test(file.name)
          },
        },
        (e, data) => (e ? reject(e) : resolve(data)),
      ),
    )
    if (!entries["shiye.db"]) throw new Error("不是完整备份")
    await files.writeAtomic(temp, prepareSerializedDatabase(entries["shiye.db"]))
    source = await openDatabase(temp)
    await initializeDatabase(source, false)
    const snapshot = await readBackupSnapshot(source, db)
    const assets = snapshot.find((t) => t.table === "assets")?.rows ?? []
    for (const a of assets) {
      const path = String(a.relative_path)
      if (
        path !== `assets/${a.hash}` ||
        !/^assets\/[a-f0-9]{64}$/.test(path) ||
        !entries[path] ||
        hashBytes(entries[path]) !== a.hash
      )
        throw new Error("附件校验失败")
    }
    verifyBackedUpFiles(
      snapshot.flatMap(({ table, rows }) =>
        ["document_contents", "published_documents", "revisions", "editor_drafts"].includes(table)
          ? rows.map((row) => String(row.envelope ?? row.content))
          : [],
      ),
      entries,
      new Set(assets.filter((a) => a.mime === partMime).map((a) => String(a.hash))),
    )
    await files.writeAtomic(`backups/before-restore-${Date.now()}.zip`, await backupBytes())
    for (const a of assets)
      await files.writeAtomic(String(a.relative_path), entries[String(a.relative_path)])
    await db.withExclusiveTransactionAsync(async (tx) => {
      await replaceBackupSnapshot(tx, snapshot)
      await tx.runAsync(
        "DELETE FROM preferences WHERE key='activeSync' OR key LIKE 'syncBase:%' OR key LIKE 'syncJournal:%' OR key LIKE 'syncStatus:%'",
      )
      for (const row of await tx.getAllAsync<{ key: string; value: string }>(
        "SELECT key,value FROM preferences WHERE key IN ('syncConfiguration:s3','syncConfiguration:webdav')",
      )) {
        try {
          const value = JSON.parse(row.value)
          value.autoSync = false
          await tx.runAsync("UPDATE preferences SET value=? WHERE key=?", JSON.stringify(value), row.key)
        } catch {
          await tx.runAsync("DELETE FROM preferences WHERE key=?", row.key)
        }
      }
    })
    clearSyncCredentials()
    await import("./preferences").then((module) => module.loadEditorPreferences())
    changed()
    return true
  } finally {
    await source?.close()
    await removeFile(temp).catch(() => {})
    working = false
  }
}

type LocalBackup = { path: string; createdAt: number; size: number; protected?: boolean }
const backupIndex = "backups/desktop-index.json"
export async function listLocalBackups(): Promise<LocalBackup[]> {
  const data = await files.read(backupIndex)
  if (!data) return []
  const entries = JSON.parse(new TextDecoder().decode(data)) as LocalBackup[]
  return entries.filter(
    (entry) => /^backups\/shiye-\d+-[a-f0-9-]+\.zip$/.test(entry.path) && Number.isFinite(entry.createdAt),
  )
}
let localBackupJob: Promise<void> | undefined
export function waitForLocalBackup() {
  return localBackupJob ?? Promise.resolve()
}
export function createLocalBackup(fetchMissing = true) {
  if (localBackupJob) return localBackupJob
  localBackupJob = writeLocalBackup(fetchMissing).finally(() => {
    localBackupJob = undefined
  })
  return localBackupJob
}
async function writeLocalBackup(fetchMissing: boolean) {
  requireStableStorage()
  if (working) throw new Error("备份任务正在进行")
  working = true
  try {
    const previous = await listLocalBackups(),
      bytes = await backupBytes(fetchMissing),
      createdAt = Date.now()
    const entry = {
      path: `backups/shiye-${createdAt}-${crypto.randomUUID()}.zip`,
      createdAt,
      size: bytes.length,
    }
    await files.writeAtomic(entry.path, bytes)
    const entries: Awaited<ReturnType<typeof listLocalBackups>> = [entry, ...previous]
    await files.writeAtomic(
      backupIndex,
      strToU8(
        JSON.stringify(
          entries
            .filter((entry) => entry.protected)
            .concat(entries.filter((entry) => !entry.protected).slice(0, 7)),
        ),
      ),
    )
    for (const old of entries.filter((entry) => !entry.protected).slice(7))
      await removeFile(old.path).catch(() => {})
    await repo.setPreference("lastBackup", createdAt)
    await repo.setPreference("backupError", "")
    changed()
  } finally {
    working = false
  }
}
export async function exportLocalBackup(entry: LocalBackup) {
  if (!(await listLocalBackups()).some((item) => item.path === entry.path)) throw new Error("备份不存在")
  const bytes = await files.read(entry.path)
  if (!bytes) throw new Error("备份文件不存在")
  await saveFile(entry.path.split("/").pop()!, bytes)
}
export async function dailyBackupIfEnabled() {
  if (isMigrating() || working || !(await repo.preference("autoBackup", false))) return
  const latest = (await listLocalBackups())[0]
  if (latest && new Date(latest.createdAt).toDateString() === new Date().toDateString()) return
  if (isMigrating()) return
  try {
    await createLocalBackup(false)
  } catch (error) {
    await repo.setPreference("backupError", String(error))
    changed()
    throw error
  }
}

export async function createUpgradeBackup() {
  await waitForLocalBackup()
  requireStableStorage()
  if (working) throw new Error("备份任务正在进行，请稍后重试升级")
  working = true
  try {
    const bytes = await backupBytes(),
      createdAt = Date.now()
    const entry = {
      path: `backups/shiye-${createdAt}-${crypto.randomUUID()}.zip`,
      createdAt,
      size: bytes.length,
      protected: true,
    }
    await files.writeAtomic(entry.path, bytes)
    const entries = await listLocalBackups()
    await files.writeAtomic(backupIndex, strToU8(JSON.stringify([entry, ...entries])))
    return entry.path
  } finally {
    working = false
  }
}
