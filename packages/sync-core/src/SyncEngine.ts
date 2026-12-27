import { payloadHash } from './payloadHash';
import { parallel, transfer } from './transfer';
import type { ObjectCodec } from './ObjectCodec';
import { runCOSSync } from './COSSyncEngine';
import { strFromU8, strToU8 } from 'fflate';
import { hashBytes } from './S3Provider';
import { isConflict, isMissing, strongETag, type SyncProvider } from './SyncProvider';

export type SyncData = Record<string, any>;
export interface Entity { key: string; value: SyncData; hash: string; bytes: Uint8Array }
export type SyncIndex = Record<string, string | null>;
export interface SyncJournalState { version: 2; records: Record<string, unknown> }
export interface LocalSyncStore {
  receipt?(key: string): Promise<string | null>;
  remember?(key: string, tag: string): Promise<void>;
  readonly codec?: ObjectCodec;
  readonly lazyAttachments?: boolean;
  uploadParts?(item: Entity, provider: SyncProvider): Promise<void>;
  journalState?(): Promise<SyncJournalState | null>;
  scan(): Promise<Map<string, Entity>>;
  base(): Promise<SyncIndex>;
  normalize(entities: Map<string, Entity>, local?: ReadonlyMap<string, Entity>): void;
  fork(entity: Entity): Entity;
  asset(hash: string): Promise<Uint8Array | null>;
  stageAsset(hash: string, bytes: Uint8Array): Promise<void>;
  apply(expected: Map<string, Entity>, entities: Map<string, Entity>, index: SyncIndex, journal?: SyncJournalState): Promise<void | boolean>;
}
export interface SyncResult { metrics?: ObjectCodec['metrics']; pendingApply?: boolean; uploaded: number; downloaded: number; conflicts: number; completedAt: number }
export function stableJson(value: any): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
export function entity(key: string, value: SyncData): Entity { const bytes = strToU8(stableJson(value)); return { key, value, bytes, hash: hashBytes(bytes) }; }
export const validKey = (key: string) => /^(document|library|group|asset)\/[a-zA-Z0-9_-]{1,128}$/.test(key);
export const validHash = (hash: unknown): hash is string => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);
function readManifest(bytes: Uint8Array): SyncIndex {
  if (bytes.length > 24 * 1024 * 1024) throw new Error('同步索引过大，请升级后重试');
  let manifest: any; try { manifest = JSON.parse(strFromU8(bytes)); } catch { throw new Error('远端同步索引损坏，未覆盖本地数据'); }
  if (manifest?.format !== 'shiye-sync' || manifest.version !== 1 || !manifest.entries || typeof manifest.entries !== 'object' || Array.isArray(manifest.entries)) throw new Error('远端数据格式不兼容，未覆盖本地数据');
  const index: SyncIndex = Object.create(null);
  for (const [key, hash] of Object.entries(manifest.entries)) { if (!validKey(key) || (hash !== null && !validHash(hash))) throw new Error('远端同步索引无效'); index[key] = hash as string | null; }
  return index;
}
export async function mergeSyncEntities(local: Map<string, Entity>, base: SyncIndex, remote: SyncIndex, fetchEntity: (key: string, hash: string) => Promise<Entity>, store: LocalSyncStore, progress?: (text: string) => void, signal?: AbortSignal) {
  const merged = new Map<string, Entity>(), tombstones = new Set<string>();
  let conflicts = 0;
  // Fetch only required attachment descriptors concurrently, then merge in the
  // original order so conflict copies and the journal remain deterministic.
  const descriptors = new Map<string, Entity>();
  const missing = Object.keys(remote).filter(key => key.startsWith('asset/') && validKey(key)
    && remote[key] && local.get(key)?.hash !== remote[key]);
  let completed = 0, last = -Infinity;
  await parallel(missing, async key => {
    descriptors.set(key, await fetchEntity(key, remote[key]!));
    completed++;
    if (Date.now() - last >= 250 || completed === missing.length) {
      progress?.(`下载附件信息 ${completed}/${missing.length} · 剩余 ${missing.length - completed} 项`);
      last = Date.now();
    }
  }, signal);
  const useRemote = async (key: string, hash: string | null) => { if (hash) merged.set(key, local.get(key)?.hash === hash ? local.get(key)! : await fetchEntity(key, hash)); else tombstones.add(key); };
  for (const key of new Set([...local.keys(), ...Object.keys(remote), ...Object.keys(base)])) {
    if (!validKey(key)) throw new Error('本地同步对象标识无效');
    const item = local.get(key), left = item?.hash ?? null, right = remote[key];
    if (key.startsWith('asset/')) { // No attachment GC: history and unknown formats may reference it.
      if (descriptors.has(key)) merged.set(key, descriptors.get(key)!); else if (right) await useRemote(key, right); else if (item) merged.set(key, item);
      continue;
    }
    if (right === undefined) { if (item) merged.set(key, item); else if (key in base) tombstones.add(key); continue; }
    if (left === right) { if (item) merged.set(key, item); else tombstones.add(key); continue; }
    const knownBase = Object.prototype.hasOwnProperty.call(base, key);
    // A freshly seeded inbox is a placeholder, not a concurrent edit of the shared library.
    if (!knownBase && key === 'library/inbox' && item?.value.created_at === 0 && item.value.deleted_at === null
      && item.value.name === '收件箱' && item.value.description === '' && item.value.cover === '#c98f5d') {
      await useRemote(key, right); continue;
    }
    const leftChanged = knownBase ? left !== base[key] : !!item;
    const rightChanged = knownBase ? right !== base[key] : true;
    if (!leftChanged) await useRemote(key, right);
    else if (!rightChanged) { if (item) merged.set(key, item); else tombstones.add(key); }
    else if (!item) { // A concurrent edit wins over a hard deletion, preserving content.
      await useRemote(key, right); conflicts++;
    } else {
      const copy = store.fork(item); merged.set(copy.key, copy); conflicts++;
      await useRemote(key, right);
    }
  }

  return { merged, tombstones, conflicts };
}
/** Hashes determine changes; wall-clock time never decides which content is discarded. */
export class SyncEngine {
  constructor(private readonly provider: SyncProvider, private readonly store: LocalSyncStore, private readonly progress: (message: string) => void = () => {}, private readonly signal?: AbortSignal) {}
  private check() { if (this.signal?.aborted) throw new Error('同步已取消'); }
  async run(): Promise<SyncResult> {
    if (this.provider.journalV2) return runCOSSync(this.provider, this.store, this.progress, this.signal);
    this.check(); this.progress('正在读取本地内容…');
    const local = await this.store.scan(), base = await this.store.base();
    const fetched = new Map<string, Entity>(), pushed = new Set<string>();
    let uploaded = 0, downloaded = 0;
    const fetchEntity = async (key: string, hash: string) => {
      const cached = fetched.get(hash); if (cached) { if (cached.key !== key) throw new Error('远端对象身份不匹配'); return cached; }
      this.check(); if (!key.startsWith('asset/')) this.progress(`正在下载内容（${downloaded + 1}）…`);
      if (this.store.codec) { const item = await this.store.codec.load(key, hash, this.provider); fetched.set(hash, item); downloaded++; return item; }
      const object = await this.provider.read(`objects/${hash}.json`);
      if (await payloadHash(object.bytes) !== hash) throw new Error('远端内容哈希校验失败');
      let value: SyncData; try { value = JSON.parse(strFromU8(object.bytes)); } catch { throw new Error('远端内容格式无效'); }
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('远端内容格式无效');
      const result: Entity = { key, hash, bytes: object.bytes, value }; fetched.set(hash, result); downloaded++; return result;
    };
    const push = async (key: string, bytes: Uint8Array, hash: string) => {
      if (pushed.has(key)) return;
      this.check();
      try { const { etag } = await this.provider.write(key, bytes, { ifNoneMatch: true }); uploaded++; await this.store.remember?.(key, etag); }
      catch (error) { if (!isConflict(error)) throw error; if (await payloadHash((await this.provider.read(key)).bytes) !== hash) throw new Error('远端不可变对象已损坏，未覆盖'); }
      pushed.add(key);
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      this.check(); this.progress('正在合并远端变更…');
      let remote: SyncIndex = Object.create(null), etag: string | undefined;
      try { const object = await this.provider.read('manifest.json'); remote = readManifest(object.bytes); etag = strongETag(object.etag); }
      catch (error) { if (!isMissing(error)) throw error; }
      const { merged, tombstones, conflicts } = await mergeSyncEntities(local, base, remote, fetchEntity, this.store, this.progress, this.signal);
      // Repair dependencies deterministically before publishing the index, so new
      // documents survive a concurrent library/group removal on another device.
      this.store.normalize(merged, local);
      const index: SyncIndex = Object.create(null);
      for (const key of tombstones) if (!merged.has(key)) index[key] = null;
      downloaded += await transfer(merged, remote, index, this.provider, this.store, this.progress, push, this.signal);
      this.check(); this.progress('正在提交同步索引…');
      const bytes = strToU8(stableJson({ format: 'shiye-sync', version: 1, entries: index }));
      if (bytes.length > 24 * 1024 * 1024) throw new Error('同步索引过大，请升级后重试');
      try {
        if (stableJson(index) !== stableJson(remote)) await this.provider.write('manifest.json', bytes, etag ? { ifMatch: etag } : { ifNoneMatch: true });
      } catch (error) { if (!isConflict(error) || attempt === 2) throw error; continue; }
      this.progress('正在保存同步内容…');
      const applied = await this.store.apply(local, merged, index);
      return { metrics: this.store.codec?.metrics, pendingApply: applied === false, uploaded, downloaded, conflicts, completedAt: Date.now() };
    }
    throw new Error('远端持续变化，请稍后重新同步');
  }
}
