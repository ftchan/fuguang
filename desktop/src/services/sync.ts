import { isMigrating, requireStableStorage } from "./storageMigration"
import { ObjectCodec } from '@yumo/sync-core/ObjectCodec.ts';
import { usesObjectProtocol, upgradeObjectProtocol } from '@yumo/sync-core/protocolUpgrade.ts';
import { syncStateKey, probeCapabilities, migrateCOSStateKey } from '@yumo/sync-core/syncState.ts';
import { create } from "zustand"
import { strToU8 } from "fflate"
import { SyncEngine, stableJson } from "@yumo/sync-core/SyncEngine.ts"
import {
  S3Provider,
  hashBytes,
  type S3Config,
  type S3Secrets,
} from "@yumo/sync-core/S3Provider.ts"
import {
  WebDAVProvider,
  type WebDAVConfig,
  type WebDAVSecrets,
} from "@yumo/sync-core/WebDAVProvider.ts"
import { TencentCOSProvider } from "@yumo/sync-core/TencentCOSProvider.ts"
import { SQLiteSyncStore } from "@yumo/sync-core/SQLiteSyncStore.ts"
import { testConnection } from "@yumo/sync-core/testConnection.ts"
import { normalizePrefix } from "@yumo/sync-core/http.ts"
import { files, secrets, nativeFetch } from "../platform/native"
import { repo, changed, isEditing, flushAll } from "./data"
export type Kind = "s3" | "webdav"
export type Config = {
  kind: "s3"
  tencentPreset?: boolean
  config: S3Config
  autoSync: boolean
  target: string
} | { kind: "webdav" ; config: WebDAVConfig ; autoSync: boolean ; target: string }
export type Credentials = S3Secrets | WebDAVSecrets
export const useSync = create<{
  running: boolean
  message: string
  failed: boolean
}>(() => ({ running: false, message: "", failed: false }))
let controller: AbortController | undefined,
  active: Promise<unknown> | undefined
const key = (kind: Kind, target: string) => `shiye.sync.${kind}.${target}`
const targetFor = (c: Config, s: Credentials) =>
  hashBytes(
    strToU8(
      stableJson([
        c.kind,
        c.config,
        c.kind === "s3"
          ? (s as S3Secrets).accessKey
          : (s as WebDAVSecrets).username,
      ]),
    ),
  )
export function provider(c: Config, s: Credentials, signal?: AbortSignal, objects = false) {
  if (objects) c = { ...c, config: { ...c.config, prefix: `${c.config.prefix}/objects-v3` } } as Config
  return c.kind === "s3"
    ? new (c.config.vendor === "tencent" ? TencentCOSProvider : S3Provider)(
        c.config,
        s as S3Secrets,
        nativeFetch,
        signal,
      )
    : new WebDAVProvider(c.config, s as WebDAVSecrets, nativeFetch, signal)
}
type SavedSecret = { version: 1; target: string; credentials: Credentials; autoSync: boolean }
type SecretSession = {
  target: string
  saved?: SavedSecret
  pending?: Promise<void>
  denied?: boolean
}

// Only the current destination for each service is kept in this WebView.
// A stale in-flight read can only update its own detached session.
const sessions = new Map<Kind, SecretSession>()
export function clearSyncCredentials() {
  sessions.clear()
}
if (typeof window !== "undefined") window.addEventListener("pagehide", clearSyncCredentials)

function sessionFor(kind: Kind, target: string) {
  const current = sessions.get(kind)
  if (current?.target === target) return current
  const next: SecretSession = { target }
  sessions.set(kind, next)
  return next
}

async function readSecret(configuration: Config, session: SecretSession) {
  try {
    const raw = await secrets.get(key(configuration.kind, configuration.target))
    const saved = raw ? JSON.parse(raw) : null
    if (saved?.version === 1 && saved.target === configuration.target &&
        targetFor(configuration, saved.credentials) === configuration.target) {
      session.saved = saved
    }
  } catch {
    // A denied keychain prompt can return focus to the window. Only retry manually.
  } finally {
    session.denied = !session.saved
  }
}

export async function loadSync(kind: Kind, background = false) {
  const configuration = await repo.preference<Config | null>(`syncConfiguration:${kind}`, null)
  const empty = { configuration, credentials: null, authorized: false }
  if (!configuration || configuration.kind !== kind || !/^[a-f0-9]{64}$/.test(configuration.target)) {
    sessions.delete(kind)
    return empty
  }
  const session = sessionFor(kind, configuration.target)
  if (!session.saved && !(background && session.denied)) {
    session.pending ??= readSecret(configuration, session).finally(() => { session.pending = undefined })
    await session.pending
  }
  const saved = session.saved
  // Recheck the binding even on a cache hit: a restored database may have a different endpoint.
  if (!saved || sessions.get(kind) !== session ||
      targetFor(configuration, saved.credentials) !== configuration.target) return empty
  return { configuration, credentials: { ...saved.credentials }, authorized: saved.autoSync === true }
}

let savingConfiguration = false
export async function saveSync(c: Config, s: Credentials) {
  requireStableStorage()
  if (savingConfiguration || active || useSync.getState().running) throw new Error("请等待同步结束")
  const normalized = {
    ...c,
    config: { ...c.config, prefix: normalizePrefix(c.config.prefix) },
  } as Config
  normalized.target = targetFor(normalized, s)
  provider(normalized, s)
  savingConfiguration = true
  try {
    const { kind, target } = normalized
    const session = sessionFor(kind, target)
    await session.pending
    const saved: SavedSecret = { version: 1, target, credentials: { ...s }, autoSync: c.autoSync }
    // Compare the persisted form: JSON drops an absent optional S3 session token.
    const raw = JSON.stringify(saved)
    const record: SavedSecret = JSON.parse(raw)
    if (!session.saved || stableJson(session.saved) !== stableJson(record)) {
      await secrets.set(key(kind, target), raw)
      sessions.set(kind, { target, saved: record })
    }
    const previous = await repo.preference<Config | null>(`syncConfiguration:${kind}`, null)
    if (stableJson(previous) !== stableJson(normalized) || await repo.selectedSync() !== kind ||
        await repo.preference<Kind | null>("activeSync", null) !== (c.autoSync ? kind : null)) {
      await repo.selectSyncConfiguration(kind, normalized)
    }
    return normalized
  } catch (error) {
    sessions.set(c.kind, { target: normalized.target, denied: true })
    throw error
  } finally {
    savingConfiguration = false
  }
}
export async function probeSync(c: Config, s: Credentials) {
  await testConnection(provider(c, s))
}
export function cancelSync() {
  controller?.abort()
}
export async function stopSync() {
  cancelSync()
  await active?.catch(() => {})
  await pendingApplyJob?.catch(() => {})
}
export function syncInProgress() { return !!(active || pendingApplyJob) }
export function synchronize(kind: Kind) {
  if (isMigrating()) return Promise.reject(new Error("存储迁移完成后才能同步"))
  if (active) return active
  active = (async () => {
    await pendingApplyJob
    await flushAll()
    const loaded = await loadSync(kind)
    if (!loaded.configuration || !loaded.credentials)
      throw new Error("请先保存同步配置和凭据")
    controller = new AbortController()
    useSync.setState({ running: true, message: "正在准备同步…", failed: false })
    const legacy = provider(loaded.configuration, loaded.credentials, controller.signal)
    const objects = await usesObjectProtocol(legacy)
    const remote = objects ? provider(loaded.configuration, loaded.credentials, controller.signal, true) : legacy
    if ('journalV2' in remote && remote.journalV2) await migrateCOSStateKey(repo, loaded.configuration.target)
    const storeTarget = syncStateKey(loaded.configuration.target, remote) + (objects ? ":objects-v3" : "")
    const codec = objects ? new ObjectCodec(repo.db, storeTarget) : undefined
    const store = new SQLiteSyncStore(repo, storeTarget, files, isEditing, codec, true)
    try {
      await repo.setPreference("syncActiveTarget",storeTarget)
      await probeCapabilities(repo, loaded.configuration.target, remote)
      await store.applyPending()
      const result = await new SyncEngine(
        remote,
        store,
        (message) => useSync.setState({ message }),
        controller.signal,
      ).run()
      await repo.setPreference(`syncStatus:${kind}`, {
        ...result,
        metrics: codec?.metrics,
        success: true,
      })
      if (!isEditing()) changed()
      useSync.setState({
        message: `${result.pendingApply ? "已传输，待退出编辑后应用" : "同步完成"}：上传 ${result.uploaded}，下载 ${result.downloaded}，冲突 ${result.conflicts}`,
      })
      return result
    } catch (e) {
      await store.fail(e).catch(() => {})
      useSync.setState({ message: String(e), failed: true })
      throw e
    } finally {
      useSync.setState({ running: false })
      controller = undefined
    }
  })().catch(error => { useSync.setState({ failed: true, message: String(error) }); throw error; }).finally(() => {
    useSync.setState({ running: false }); controller = undefined
    active = undefined
    void applyPendingSync().catch(error => useSync.setState({ failed: true, message: String(error) }))
  })
  return active
}
export async function autoSync() {
  if (active || savingConfiguration || isMigrating()) return
  await applyPendingSync()
  const kind = await repo.selectedSync()
  if (!kind) return
  const config = await repo.preference<Config | null>(`syncConfiguration:${kind}`, null)
  if (config?.autoSync !== true || savingConfiguration) return
  const loaded = await loadSync(kind, true)
  if (!savingConfiguration && !isMigrating() && loaded.configuration?.autoSync && loaded.authorized)
    await synchronize(kind)
}

let pendingApplyJob: Promise<void> | undefined;
export function applyPendingSync(): Promise<void> {
  if (pendingApplyJob) return pendingApplyJob;
  if (active || isMigrating() || isEditing()) return Promise.resolve();
  pendingApplyJob = (async () => {
    const targets = await repo.db.getAllAsync<{ target: string }>('SELECT target FROM sync_pending');
    for (const { target } of targets) {
      const store = new SQLiteSyncStore(repo, target, files, isEditing, target.endsWith(':objects-v3') ? new ObjectCodec(repo.db, target) : undefined,true);
      if (await store.applyPending()) { changed(); useSync.setState({ message: '远端内容已应用；新修改将在下一次同步上传' }); }
    }
  })().finally(() => { pendingApplyJob = undefined; });
  return pendingApplyJob;
}
if (typeof window !== 'undefined') window.addEventListener('yumo-editing-ended', () => { void applyPendingSync().catch(error => useSync.setState({ failed: true, message: String(error) })); });

export async function upgradeSync(kind: Kind, backup: () => Promise<string>) {
  requireStableStorage()
  if (active || isEditing()) throw new Error('请保存并退出编辑，再升级同步格式');
  const loaded = await loadSync(kind);
  if (!loaded.configuration || !loaded.credentials) throw new Error('请先保存同步配置');
  // Backup must finish before taking the sync lock (backup waits for active sync).
  const backupPath = await backup();
  requireStableStorage()
  if (active || isEditing()) throw new Error('备份期间状态发生变化，请退出编辑或等待同步结束后重试升级');
  active = (async () => {
    useSync.setState({ running: true, failed: false, message: '正在升级同步格式…' });
    try {
      const legacy = provider(loaded.configuration!, loaded.credentials!), next = provider(loaded.configuration!, loaded.credentials!, undefined, true);
      await probeCapabilities(repo, loaded.configuration!.target, legacy);
      const target = syncStateKey(loaded.configuration!.target, legacy), nextTarget = `${target}:objects-v3`;
      await upgradeObjectProtocol({ repo, target, legacy, next,
        oldStore: new SQLiteSyncStore(repo,target,files,isEditing),
        newStore: new SQLiteSyncStore(repo,nextTarget,files,isEditing,new ObjectCodec(repo.db,nextTarget)),
        backup: async () => backupPath, progress: message => useSync.setState({ message }) });
      await repo.setPreference("syncActiveTarget", nextTarget);
      changed(); useSync.setState({ message: '历史增量格式已启用，旧远端内容和升级备份均已保留' });
    } finally { useSync.setState({ running: false }); }
  })().finally(() => { active = undefined; });
  return active;
}
