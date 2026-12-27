import { strToU8, strFromU8 } from 'fflate';
import { hashBytes } from './S3Provider';
import { isMissing, type SyncProvider } from './SyncProvider';
import type { DocumentRepository } from '@yumo/core/storage/DocumentRepository.ts';
import { SyncEngine, stableJson } from './SyncEngine';
import type { SQLiteSyncStore } from './SQLiteSyncStore';
export const upgradeMarker = strToU8(stableJson({ format: 'shiye-upgraded', version: 3, namespace: 'objects-v3' }));
const markerKey = (provider: SyncProvider) => provider.journalV2 ? `changes/${hashBytes(upgradeMarker)}.json` : 'manifest.json';
export async function usesObjectProtocol(provider: SyncProvider) {
  try {
    const value = JSON.parse(strFromU8((await provider.read(markerKey(provider))).bytes));
    if (value?.format !== 'shiye-upgraded') return false;
    if (value.version !== 3 || value.namespace !== 'objects-v3') throw new Error('远端协议较新，请升级应用');
    return true;
  } catch (error) { if (isMissing(error)) return false; throw error; }
}
async function legacyIdentity(provider: SyncProvider) {
  if (!provider.journalV2) {
    try { const object = await provider.read('manifest.json'); return { hash: hashBytes(object.bytes), etag: object.etag, bytes: strFromU8(object.bytes) }; }
    catch (error) { if (isMissing(error)) return { hash: '', etag: '', bytes: '' }; throw error; }
  }
  const entries: string[] = [], seen = new Set<string>(); let cursor: string | undefined;
  do { const page = await provider.list('changes/', cursor); entries.push(...page.objects.map(item => item.key)); cursor = page.cursor; if (cursor && seen.has(cursor)) throw new Error('分页标记重复'); if (cursor) seen.add(cursor); } while (cursor);
  return { hash: hashBytes(strToU8(entries.sort().join('\n'))), etag: '', bytes: JSON.stringify(entries) };
}
/** User must stop old devices first. No remote objects/history are deleted. */
export async function upgradeObjectProtocol(options: { repo: DocumentRepository; target: string; legacy: SyncProvider; next: SyncProvider; oldStore: SQLiteSyncStore; newStore: SQLiteSyncStore; backup(): Promise<string>; progress(message: string): void }) {
  const { repo,target,legacy,next,oldStore,newStore,backup,progress } = options;
  if (await usesObjectProtocol(legacy)) return;
  progress('正在生成升级前完整备份…');
  const backupPath = await backup();
  await repo.setPreference(`protocolUpgrade:${target}`, { stage: 'backed_up', backupPath, at: Date.now() });
  progress('正在收齐旧格式内容…');
  const old = await new SyncEngine(legacy,oldStore,progress).run();
  if (old.pendingApply) throw new Error('请退出编辑并应用待处理内容后升级');
  const before = await legacyIdentity(legacy);
  await repo.setPreference(`protocolUpgrade:${target}`, { stage: 'copying', backupPath, legacy: before.bytes, at: Date.now() });
  const migrated = await new SyncEngine(next,newStore,progress).run();
  if (migrated.pendingApply) throw new Error('升级期间发生编辑，旧远端保留；退出编辑后重试');
  // Read every reachable root through the decoder before making the new namespace active.
  const index = await newStore.base();
  for (const [key, hash] of Object.entries(index)) if (hash) await newStore.codec!.load(key, hash, next, true);
  if ((await legacyIdentity(legacy)).hash !== before.hash) throw new Error('旧设备仍在写入，已暂停切换；停止其他设备后重试');
  progress('正在切换协议并保护旧客户端…');
  await legacy.write(markerKey(legacy), upgradeMarker, legacy.journalV2 ? { ifNoneMatch: true } : before.etag ? { ifMatch: before.etag } : { ifNoneMatch: true });
  if (!await usesObjectProtocol(legacy)) throw new Error('协议切换校验失败');
  await repo.setPreference(`protocolUpgrade:${target}`, { stage: 'complete', backupPath, legacy: before.bytes, at: Date.now() });
}
