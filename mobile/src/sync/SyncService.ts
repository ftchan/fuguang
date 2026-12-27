import { usesObjectProtocol, upgradeObjectProtocol } from '@yumo/sync-core/protocolUpgrade.ts';
import { syncStateKey, probeCapabilities, migrateCOSStateKey } from '@yumo/sync-core/syncState.ts';
import { onEditingEnded } from '../editor/editingActivity';
import type { SyncProvider } from './SyncProvider';
import { TencentCOSProvider } from './TencentCOSProvider';
import { isEditing } from '../editor/editingActivity';
import { notifyDataChanged } from '../storage/changes';
import * as SecureStore from 'expo-secure-store';
import { fetch as nativeFetch } from 'expo/fetch';
import { create } from 'zustand';
import { strToU8 } from 'fflate';
import type { DocumentRepository } from '../storage/DocumentRepository';
import { S3Provider, hashBytes, type S3Config, type S3Secrets } from './S3Provider';
import { WebDAVProvider, type WebDAVConfig, type WebDAVSecrets } from './WebDAVProvider';
import { normalizePrefix, type SyncFetch } from './http';
import { SQLiteSyncStore } from './SQLiteSyncStore';
import { stableJson, SyncEngine, type SyncResult } from './SyncEngine';
import { testConnection } from './testConnection';
export type SyncKind = 's3' | 'webdav';
export type SyncConfiguration = { kind: 's3'; tencentPreset?: boolean; config: S3Config; autoSync: boolean; target: string } | { kind: 'webdav'; config: WebDAVConfig; autoSync: boolean; target: string };
export type SyncCredentials = S3Secrets | WebDAVSecrets;
export interface SyncStatus { target: string; state: 'success' | 'error'; message: string; at: number; result?: SyncResult }
export const defaults = {
  s3: { endpoint: '', region: 'us-east-1', bucket: '', prefix: 'shiye-v1', pathStyle: true, allowHttp: false } as S3Config,
  webdav: { url: '', prefix: 'shiye-v1', allowHttp: false } as WebDAVConfig,
};
export const useSyncRuntime = create<{ kind?: SyncKind; running: boolean; progress: string; originPath?: string; pull?: boolean; outcome?: { id: number; message: string; failed: boolean } }>(() => ({ running: false, progress: '' }));
let savingConfiguration = false;
let outcomeSequence = 0;
let selectedRun: Promise<SyncResult | undefined> | undefined;
let currentController: AbortController | undefined;
const secretKey = (kind: SyncKind, target: string) => `shiye.sync.${kind}.${target}`;
export function createProvider(configuration: SyncConfiguration, credentials: SyncCredentials, signal?: AbortSignal, objects = false): SyncProvider {
  if (objects) configuration = { ...configuration, config: { ...configuration.config, prefix: `${configuration.config.prefix}/objects-v3` } } as SyncConfiguration;
  return configuration.kind === 's3' ? new (configuration.config.vendor === 'tencent' ? TencentCOSProvider : S3Provider)(configuration.config, credentials as S3Secrets, nativeFetch as SyncFetch, signal) : new WebDAVProvider(configuration.config, credentials as WebDAVSecrets, nativeFetch as SyncFetch, signal);
}
function targetFor(configuration: SyncConfiguration, credentials: SyncCredentials) {
  const identity = configuration.kind === 's3' ? (credentials as S3Secrets).accessKey : (credentials as WebDAVSecrets).username;
  return hashBytes(strToU8(stableJson([configuration.kind, configuration.config, identity])));
}
export async function loadConfiguration(repo: DocumentRepository, kind: SyncKind) {
  let configuration = await repo.preference<SyncConfiguration | null>(`syncConfiguration:${kind}`, null);
  if (configuration?.kind !== kind) configuration = null;
  const value = configuration && /^[a-f0-9]{64}$/.test(configuration.target) ? await SecureStore.getItemAsync(secretKey(kind, configuration.target)).catch(() => null) : null;
  let credentials: SyncCredentials | null = null, autoSyncAuthorized = false;
  if (value && configuration) {
    try {
      const saved = JSON.parse(value);
      // A restored/tampered SQLite backup cannot redirect existing credentials
      // or grant automatic network access without a matching secure-store record.
      if (saved.version === 1 && saved.target === configuration.target && targetFor(configuration, saved.credentials) === configuration.target) {
        createProvider(configuration, saved.credentials);
        credentials = saved.credentials; autoSyncAuthorized = saved.autoSync === true;
      }
    } catch { /* Require re-entry if the secure record or configuration is damaged. */ }
  }
  const status = await repo.preference<SyncStatus | null>(`syncStatus:${kind}`, null);
  if (configuration && await repo.selectedSync() !== kind) configuration = { ...configuration, autoSync: false };
  return { configuration, credentials, status, autoSyncAuthorized };
}
export async function saveConfiguration(repo: DocumentRepository, configuration: SyncConfiguration, credentials: SyncCredentials) {
  if (savingConfiguration || useSyncRuntime.getState().running) throw new Error('请等待当前同步操作完成');
  savingConfiguration = true;
  try {
  createProvider(configuration, credentials); // Validate before writing either store.
  const normalized = { ...configuration, config: { ...configuration.config, prefix: normalizePrefix(configuration.config.prefix) }, target: '' } as SyncConfiguration;
  normalized.target = targetFor(normalized, credentials);
  const previous = await repo.preference<SyncConfiguration | null>(`syncConfiguration:${configuration.kind}`, null);
  // Bind credentials to the destination before changing the SQLite pointer.
  // A failed config save must not send a new server's password to the old server.
  await SecureStore.setItemAsync(secretKey(configuration.kind, normalized.target), JSON.stringify({ version: 1, target: normalized.target, credentials, autoSync: normalized.autoSync === true }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  try { await repo.selectSyncConfiguration(configuration.kind, normalized); }
  catch (error) { if (previous?.target !== normalized.target) await SecureStore.deleteItemAsync(secretKey(configuration.kind, normalized.target)).catch(() => {}); throw error; }
  if (previous && previous.target !== normalized.target) await SecureStore.deleteItemAsync(secretKey(configuration.kind, previous.target)).catch(() => {});
  return normalized;
  } finally { savingConfiguration = false; }
}
export async function forgetConfiguration(repo: DocumentRepository, kind: SyncKind) {
  if (savingConfiguration || useSyncRuntime.getState().running) throw new Error('请等待当前同步操作完成');
  const configuration = await repo.preference<SyncConfiguration | null>(`syncConfiguration:${kind}`, null);
  if (configuration) await SecureStore.deleteItemAsync(secretKey(kind, configuration.target));
  await repo.db.withExclusiveTransactionAsync(async tx => {
    await tx.runAsync('DELETE FROM preferences WHERE key IN (?,?)', `syncConfiguration:${kind}`, `syncStatus:${kind}`);
    const selected = await tx.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key=?', 'selectedSync');
    if (selected && JSON.parse(selected.value) === kind) await tx.runAsync('DELETE FROM preferences WHERE key=?', 'selectedSync');
    const active = await tx.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key=?', 'activeSync');
    if (active && JSON.parse(active.value) === kind) await tx.runAsync('DELETE FROM preferences WHERE key=?', 'activeSync');
  });
}
export function cancelSync() { currentController?.abort(); }
export async function stopSyncBeforeRestore() {
  cancelSync();
  if (!useSyncRuntime.getState().running) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { unsubscribe(); reject(new Error('当前同步尚未结束，请稍后再恢复备份')); }, 45000);
    const unsubscribe = useSyncRuntime.subscribe(state => { if (!state.running) { clearTimeout(timer); unsubscribe(); resolve(); } });
  });
}
export async function syncNow(repo: DocumentRepository, kind: SyncKind, originPath?: string, pull = false) {
  if (savingConfiguration || useSyncRuntime.getState().running) throw new Error('同步正在进行，请稍后重试');
  useSyncRuntime.setState({ running: true, kind });
  await pendingApplyJob?.catch(() => {});
  const controller = new AbortController(); currentController = controller;
  useSyncRuntime.setState({ kind, running: true, originPath, pull, progress: '正在读取同步配置…' });
  let target = '';
  let store: SQLiteSyncStore | undefined;
  try {
    if (await repo.selectedSync() !== kind) throw new Error('请先保存配置以切换到此同步方式');
    const { configuration, credentials } = await loadConfiguration(repo, kind);
    if (!configuration || !credentials) throw new Error('请先保存同步配置和凭据');
    target = configuration.target;
    const legacy = createProvider(configuration, credentials, controller.signal);
    const objects = await usesObjectProtocol(legacy);
    const provider = objects ? createProvider(configuration, credentials, controller.signal, true) : legacy;
    useSyncRuntime.setState({ progress: '正在验证连接和并发保护…' });
    await probeCapabilities(repo, target, provider);
    if (provider.journalV2) await migrateCOSStateKey(repo, target);
    const storeTarget = syncStateKey(target, provider) + (objects ? ":objects-v3" : "");
    await repo.setPreference("syncActiveTarget",storeTarget);
    store = new SQLiteSyncStore(repo, storeTarget);
    await store.applyPending();
    pendingRepository = repo;
    const result = await new SyncEngine(provider, store, progress => useSyncRuntime.setState({ progress }), controller.signal).run();
    const status: SyncStatus = { target, state: 'success', message: `${result.pendingApply ? "已传输，待退出编辑后应用；" : ""}上传 ${result.uploaded} 项，下载 ${result.downloaded} 项${result.conflicts ? `，保留 ${result.conflicts} 项冲突` : ''}`, at: result.completedAt, result };
    if (!isEditing()) notifyDataChanged();
    await repo.setPreference(`syncStatus:${kind}`, status);
    useSyncRuntime.setState({ outcome: { id: ++outcomeSequence, failed: false, message: `同步完成：${status.message}` } });
    return result;
  } catch (error) {
    await store?.fail(error).catch(() => {});
    useSyncRuntime.setState({ outcome: { id: ++outcomeSequence, failed: true, message: controller.signal.aborted ? '同步已取消' : `同步失败：${error instanceof Error ? error.message : '请稍后重试'}` } });
    if (target) await repo.setPreference(`syncStatus:${kind}`, { target, state: 'error', message: error instanceof Error ? error.message : '同步失败', at: Date.now() } satisfies SyncStatus);
    throw error;
  } finally { currentController = undefined; useSyncRuntime.setState({ running: false, progress: '' }); await applyPendingSync(repo).catch(error => useSyncRuntime.setState({ outcome: { id: ++outcomeSequence, failed: true, message: String(error) } })); }
}
export async function autoSyncIfEnabled(repo: DocumentRepository) {
  if (useSyncRuntime.getState().running) return;
  await applyPendingSync(repo);
  const kind = await repo.preference<SyncKind | null>('activeSync', null);
  if (!kind || !['s3', 'webdav'].includes(kind) || await repo.selectedSync() !== kind) return;
  const config = await repo.preference<SyncConfiguration | null>(`syncConfiguration:${kind}`, null);
  if (config?.autoSync !== true) return;
  const { configuration, credentials, status, autoSyncAuthorized } = await loadConfiguration(repo, kind);
  if (!configuration?.autoSync || !autoSyncAuthorized || !credentials || (status && Date.now() - status.at < 60000)) return;
  await syncNow(repo, kind);
}

// Owned by the service, not a screen effect: navigation never aborts the run.
export function syncSelected(repo: DocumentRepository, originPath: string): Promise<SyncResult | undefined> {
  if (selectedRun) return selectedRun;
  if (useSyncRuntime.getState().running) return Promise.resolve(undefined);
  selectedRun = (async () => {
    const previousOutcome = useSyncRuntime.getState().outcome?.id;
    try {
      const kind = await repo.selectedSync();
      if (!kind) throw new Error('本地内容已刷新，请先在同步设置中配置云端服务');
      if (useSyncRuntime.getState().running) return undefined;
          return await syncNow(repo, kind, originPath, true);
    } catch (error) {
      if (useSyncRuntime.getState().outcome?.id === previousOutcome) useSyncRuntime.setState({ outcome: { id: ++outcomeSequence, failed: true, message: error instanceof Error ? error.message : '同步未开始，请稍后重试' } });
      throw error;
    } finally { selectedRun = undefined; }
  })();
  return selectedRun;
}

let pendingRepository: DocumentRepository | undefined;
let pendingApplyJob: Promise<void> | undefined;
export function applyPendingSync(repo: DocumentRepository): Promise<void> {
  pendingRepository = repo;
  if (pendingApplyJob) return pendingApplyJob;
  if (useSyncRuntime.getState().running || isEditing()) return Promise.resolve();
  pendingApplyJob = (async () => {
    const targets = await repo.db.getAllAsync<{ target: string }>('SELECT target FROM sync_pending');
    for (const { target } of targets) if (await new SQLiteSyncStore(repo, target).applyPending()) notifyDataChanged();
  })().finally(() => { pendingApplyJob = undefined; });
  return pendingApplyJob;
}
onEditingEnded(() => { if (pendingRepository) void applyPendingSync(pendingRepository).catch(error => useSyncRuntime.setState({ outcome: { id: ++outcomeSequence, failed: true, message: String(error) } })); });

export async function upgradeSync(repo: DocumentRepository, kind: SyncKind, backup: () => Promise<string>) {
  if (isEditing() || useSyncRuntime.getState().running || savingConfiguration) throw new Error('请保存并退出编辑，再升级同步格式');
  const { configuration, credentials } = await loadConfiguration(repo, kind);
  if (!configuration || !credentials) throw new Error('请先保存同步配置');
  const backupPath = await backup();
  if (useSyncRuntime.getState().running || isEditing()) throw new Error('备份期间状态发生变化，请退出编辑或等待同步结束后重试升级');
  useSyncRuntime.setState({ running: true, kind, progress: '正在升级同步格式…' });
  try {
    const legacy = createProvider(configuration,credentials), next = createProvider(configuration,credentials,undefined,true);
    await probeCapabilities(repo,configuration.target,legacy);
    const target = syncStateKey(configuration.target,legacy);
    await upgradeObjectProtocol({ repo,target,legacy,next,oldStore: new SQLiteSyncStore(repo,target),newStore: new SQLiteSyncStore(repo,`${target}:objects-v3`), backup: async () => backupPath, progress: progress => useSyncRuntime.setState({ progress }) });
    await repo.setPreference("syncActiveTarget",`${target}:objects-v3`);
    notifyDataChanged();
  } finally { useSyncRuntime.setState({ running: false, progress: '' }); }
}
