import { payloadHash } from './payloadHash';
import { transfer } from './transfer';
import { strFromU8, strToU8 } from 'fflate';
import { hashBytes } from './S3Provider';
import { entity, mergeSyncEntities, stableJson, validHash, validKey, type Entity, type LocalSyncStore, type SyncIndex, type SyncJournalState, type SyncResult } from './SyncEngine';
import type { SyncProvider } from './SyncProvider';

type Commit = { format: 'shiye-cos-changes'; version: 2; parents: string[]; changes: SyncIndex };
const maxRecords = 10000, maxBytes = 192 * 1024 * 1024;
function parseCommit(id: string, bytes: Uint8Array): Commit {
  if (!validHash(id) || bytes.length > 24 * 1024 * 1024 || hashBytes(bytes) !== id) throw new Error('腾讯云变更记录哈希校验失败，未覆盖本地数据');
  let value: any; try { value = JSON.parse(strFromU8(bytes)); } catch { throw new Error('腾讯云变更记录损坏，未覆盖本地数据'); }
  if (value?.format !== 'shiye-cos-changes' || value.version !== 2 || !Array.isArray(value.parents) || value.parents.length > maxRecords || new Set(value.parents).size !== value.parents.length || value.parents.some((parent: unknown) => !validHash(parent) || parent === id) || !value.changes || typeof value.changes !== 'object' || Array.isArray(value.changes)) throw new Error('腾讯云变更记录格式不兼容，未覆盖本地数据');
  for (const [key, hash] of Object.entries(value.changes)) if (!validKey(key) || (hash !== null && !validHash(hash)) || (key.startsWith('asset/') && hash === null)) throw new Error('腾讯云变更记录包含无效对象或附件删除，未覆盖本地数据');
  if (hashBytes(strToU8(stableJson(value))) !== id) throw new Error('腾讯云变更记录编码不规范，未覆盖本地数据');
  return value;
}
/** Multi-value registers retain concurrent versions. Parents acknowledge only observed changes. */
export async function runCOSSync(provider: SyncProvider, store: LocalSyncStore, progress: (text: string) => void, signal?: AbortSignal): Promise<SyncResult> {
  const check = () => { if (signal?.aborted) throw new Error('同步已取消'); };
  check(); if (!store.journalState) throw new Error('本地存储不支持腾讯云变更记录，请升级应用');
  const local = await store.scan(), saved = await store.journalState();
  if (saved && (saved.version !== 2 || !saved.records || typeof saved.records !== 'object' || Array.isArray(saved.records))) throw new Error('本地腾讯云同步记录无效，原始笔记已保留');
  const base = saved ? await store.base() : {};
  const records = new Map<string, Commit>(), pending = new Set<string>();
  let total = 0, uploaded = 0, downloaded = 0;
  const accept = (id: string, bytes: Uint8Array) => {
    total += bytes.length;
    if (total > maxBytes || records.size >= maxRecords) throw new Error('腾讯云变更历史超过本版本容量限制，已停止而未截断数据');
    const record = parseCommit(id, bytes); records.set(id, record); for (const parent of record.parents) if (!records.has(parent)) pending.add(parent);
  };
  for (const [id, record] of Object.entries(saved?.records ?? {})) accept(id, strToU8(stableJson(record)));
  progress('正在读取腾讯云独立变更记录…');
  const seen = new Set<string>(); let cursor: string | undefined;
  do {
    check(); const page = await provider.list('changes/', cursor);
    for (const item of page.objects) {
      const match = /^changes\/([a-f0-9]{64})\.json$/.exec(item.key);
      if (!match) throw new Error('腾讯云变更记录名称无效，已停止同步');
      if (!records.has(match[1])) pending.add(match[1]);
    }
    cursor = page.cursor;
    if (cursor && seen.has(cursor)) throw new Error('腾讯云变更列表分页标记重复，已停止同步');
    if (cursor) seen.add(cursor);
    if (pending.size + records.size > maxRecords) throw new Error('腾讯云变更记录数量超过本版本限制');
  } while (cursor);
  for (const id of pending) {
    if (records.has(id)) continue;
    check(); accept(id, (await provider.read(`changes/${id}.json`)).bytes); downloaded++;
  }
  // Iterative topological sort validates all causal dependencies without recursion.
  const remaining = new Map<string, number>(), children = new Map<string, string[]>(), heads = new Set(records.keys());
  for (const [id, record] of records) {
    remaining.set(id, record.parents.length);
    for (const parent of record.parents) {
      if (!records.has(parent)) throw new Error('腾讯云变更记录缺少依赖，原始笔记已保留');
      heads.delete(parent); const list = children.get(parent) ?? []; list.push(id); children.set(parent, list);
    }
  }
  const order = [...remaining].filter(([, count]) => !count).map(([id]) => id).sort();
  for (let index = 0; index < order.length; index++) for (const child of children.get(order[index]) ?? []) { const count = remaining.get(child)! - 1; remaining.set(child, count); if (!count) order.push(child); }
  if (order.length !== records.size) throw new Error('腾讯云变更记录存在依赖循环，已停止同步');
  const ancestor = (older: string, newer: string) => {
    const queue = [newer], visited = new Set<string>();
    while (queue.length) { const id = queue.pop()!; if (id === older) return true; if (visited.has(id)) continue; visited.add(id); queue.push(...records.get(id)!.parents); }
    return false;
  };
  const registers = new Map<string, Map<string, string | null>>();
  for (const id of order) {
    check();
    for (const [key, hash] of Object.entries(records.get(id)!.changes)) {
      const register = registers.get(key) ?? new Map<string, string | null>();
      for (const previous of register.keys()) if (ancestor(previous, id)) register.delete(previous);
      register.set(id, hash); registers.set(key, register);
    }
  }
  const fetched = new Map<string, Entity>();
  const fetchEntity = async (key: string, hash: string): Promise<Entity> => {
    const cached = fetched.get(hash); if (cached) { if (cached.key !== key) throw new Error('腾讯云内容对象身份不匹配'); return cached; }
    if (local.get(key)?.hash === hash) return local.get(key)!;
    check(); if (!key.startsWith('asset/')) progress(`正在下载内容（${downloaded + 1}）…`);
    if (store.codec) { const item = await store.codec.load(key, hash, provider); fetched.set(hash, item); downloaded++; return item; }
    const bytes = (await provider.read(`objects/${hash}.json`)).bytes;
    if (await payloadHash(bytes) !== hash) throw new Error('腾讯云正文哈希校验失败，未覆盖本地数据');
    let value: any; try { value = JSON.parse(strFromU8(bytes)); } catch { throw new Error('腾讯云正文数据损坏'); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('腾讯云正文格式无效');
    const item = { key, hash, bytes, value }; fetched.set(hash, item); downloaded++; return item;
  };
  const remote: SyncIndex = Object.create(null), rawIndex: SyncIndex = Object.create(null), resolved = new Set<string>(), synthetic = new Map<string, Entity>();
  let remoteConflicts = 0;
  for (const key of [...registers.keys()].sort()) {
    const variants = new Set(registers.get(key)!.values()), live = [...variants].filter((hash): hash is string => hash !== null).sort();
    remote[key] = rawIndex[key] = live[0] ?? null;
    if (variants.size > 1 && !key.startsWith('asset/')) { resolved.add(key); remoteConflicts += variants.size - 1; }
    if (key.startsWith('asset/')) continue;
    for (const hash of live.slice(1)) {
      const copy = store.fork(await fetchEntity(key, hash));
      synthetic.set(copy.key, copy); fetched.set(copy.hash, copy);
    }
  }
  for (const [key, item] of synthetic) {
    if (remote[key] !== undefined && remote[key] !== item.hash) throw new Error('腾讯云冲突副本标识重复且内容不同，已保留本地数据');
    remote[key] = item.hash;
  }
  progress('正在合并腾讯云各设备修改…');
  const { merged, tombstones, conflicts } = await mergeSyncEntities(local, base, remote, fetchEntity, store, progress, signal);
  store.normalize(merged, local);
  const index: SyncIndex = Object.create(null);
  for (const key of tombstones) if (!merged.has(key)) index[key] = null;
  const push = async (key: string, bytes: Uint8Array) => { check(); const { etag } = await provider.write(key, bytes, { ifNoneMatch: true }); uploaded++; if (!key.startsWith('changes/')) await store.remember?.(key, etag); };
  downloaded += await transfer(merged, rawIndex, index, provider, store, progress, push, signal);
  check();
  const changes: SyncIndex = Object.create(null);
  for (const [key, hash] of Object.entries(index)) if (rawIndex[key] !== hash || resolved.has(key)) changes[key] = hash;
  // Each device publishes independently. Content-addressed names never contain
  // different bytes, even if COS accepts simultaneous writes to the same key.
  if (Object.keys(changes).length) {
    const commit: Commit = { format: 'shiye-cos-changes', version: 2, parents: [...heads].sort(), changes };
    const bytes = strToU8(stableJson(commit)), id = hashBytes(bytes);
    if (bytes.length > 24 * 1024 * 1024 || total + bytes.length > maxBytes || records.size >= maxRecords) throw new Error('腾讯云同步记录超过本版本容量限制');
    progress('正在提交独立变更记录…'); await push(`changes/${id}.json`, bytes); records.set(id, commit);
  }
  progress('正在保存同步内容…');
  const journal: SyncJournalState = { version: 2, records: Object.fromEntries(records) };
  const applied = await store.apply(local, merged, index, journal);
  return { metrics: store.codec?.metrics, pendingApply: applied === false, uploaded, downloaded, conflicts: conflicts + remoteConflicts, completedAt: Date.now() };
}
