import { randomUUID } from '@yumo/core/ports.ts';
import { strToU8 } from 'fflate';
import { isConflict, strongETag, type SyncProvider } from './SyncProvider';
import { hashBytes } from './S3Provider';

/** Read/write probes live only under the configured app prefix; never touch user objects. */
export async function testConnection(provider: SyncProvider) {
  if (provider.checkConnection) return provider.checkConnection();
  const key = `probes/${randomUUID()}.bin`, original = strToU8('shiye-connection-test-v1'), changed = strToU8('concurrency-test');
  let created = false;
  try {
    await provider.write(key, original, { ifNoneMatch: true }); created = true;
    const saved = await provider.read(key); strongETag(saved.etag);
    if (hashBytes(saved.bytes) !== hashBytes(original)) throw new Error('远端读写校验失败');
    for (const condition of [{ ifNoneMatch: true }, { ifMatch: '"shiye-impossible-etag"' }]) {
      let rejected = false;
      try { await provider.write(key, changed, condition); } catch (error) { if (!isConflict(error)) throw error; rejected = true; }
      const check = await provider.read(key);
      if (!rejected || hashBytes(check.bytes) !== hashBytes(original)) throw new Error('此服务不支持可靠的条件写入，无法安全进行多设备同步');
    }
    await provider.write(key, changed, { ifMatch: strongETag(saved.etag) });
    if (hashBytes((await provider.read(key)).bytes) !== hashBytes(changed)) throw new Error('远端条件写入校验失败');
  } finally { if (created) { try { await provider.delete(key); } catch { /* An orphaned random probe cannot damage application data. */ } } }
}
