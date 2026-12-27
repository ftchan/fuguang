import { payloadHash } from './payloadHash';
import { downloadAsset, partMime, retryTransfer } from './attachments';
import type { Entity, LocalSyncStore, SyncIndex } from './SyncEngine';
import type { SyncProvider } from './SyncProvider';

// Drain active workers before returning an error. No background writes may outlive a sync.
export async function parallel<T>(items: T[], work: (item: T) => Promise<void>, signal?: AbortSignal) {
  let next = 0, failure: { error: unknown } | undefined;
  const worker = async () => {
    while (!failure && next < items.length && !signal?.aborted) {
      try { await work(items[next++]); }
      catch (error) { failure ??= { error }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
  if (signal?.aborted) throw new Error('同步已取消');
  if (failure) throw failure.error;
}

export async function transfer(
  merged: Map<string, Entity>, remote: SyncIndex, index: SyncIndex,
  provider: SyncProvider, store: LocalSyncStore, progress: (message: string) => void,
  push: (key: string, bytes: Uint8Array, hash: string) => Promise<void>,
  signal?: AbortSignal,
) {
  const items = [...merged.values()];
  const uploads: string[] = [];
  for (const item of items) {
    index[item.key] = item.hash;
    if (remote[item.key] !== item.hash) uploads.push('objects/' + item.hash + '.json');
    if (item.key.startsWith('asset/') && !remote[item.key]) uploads.push('assets/' + item.key.slice(6));
  }
  if (uploads.length >= 12 && provider.prepareWrites) {
    progress('正在核对云端已有文件…');
    await provider.prepareWrites(uploads);
  }
  const start = Date.now();
  let done = 0, bytes = 0, downloaded = 0, last = -Infinity, reused = 0;
  const report = () => {
    const now = Date.now();
    if (done !== items.length && now - last < 250) return;
    last = now;
    const rate = bytes / Math.max(0.1, (now - start) / 1000) / 1024;
    const speed = rate >= 1024 ? (rate / 1024).toFixed(1) + ' MB/s' : Math.round(rate) + ' KB/s';
    progress(`同步 ${done}/${items.length} · 剩余 ${items.length - done} 项${bytes ? ' · 平均 ' + speed : ''}${reused ? ' · 已复用 ' + reused + ' 个对象' : ''}`);
  };
  report();
  const send = async (key: string, data: Uint8Array, hash: string) => {
    if (signal?.aborted) throw new Error('同步已取消');
    if (store.receipt && provider.matches) {
      const tag = await store.receipt(key);
      if (tag && await provider.matches(key, tag, data.length)) { reused++; return; }
    }
    await push(key, data, hash);
    bytes += data.length;
  };
  const process = async (item: Entity) => {
    const key = item.key;
    if (key.startsWith('asset/')) {
      const hash = key.slice(6);
      if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('附件标识无效');
      if (!(store.lazyAttachments && remote[key] === item.hash && item.value.mime === partMime)) {
        let data = await store.asset(hash);
        if (!data || await payloadHash(data) !== hash) {
          data = await downloadAsset(provider, hash, signal);
          downloaded++; bytes += data.length;
          if (data.length !== item.value.size) throw new Error('附件大小与元数据不一致');
          await store.stageAsset(hash, data);
        }
        if (data.length !== item.value.size) throw new Error('附件大小与元数据不一致');
        if (!remote[key]) await retryTransfer(() => send('assets/' + hash, data!, hash), signal);
      }
    }
    if (remote[key] !== item.hash) {
      await store.uploadParts?.(item, provider);
      await send('objects/' + item.hash + '.json', item.bytes, item.hash);
    }
    done++; report();
  };
  // Keep large files and document history bundles out of the four-worker memory budget.
  const small: Entity[] = [], large: Entity[] = [];
  for (const item of items) {
    const heavy = item.key.startsWith('asset/') ? item.value.size > 4 * 1024 * 1024
      : item.bytes.length > 4 * 1024 * 1024 || (store.codec && item.key.startsWith('document/'));
    (heavy ? large : small).push(item);
  }
  await parallel(small, process, signal);
  for (const item of large) await parallel([item], process, signal);
  return downloaded;
}
