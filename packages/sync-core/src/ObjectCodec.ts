import { payloadHash } from './payloadHash';
import { strFromU8, strToU8 } from 'fflate';
import type { SQLiteDatabase } from '@yumo/core/ports.ts';
import { entity, stableJson, validHash, type Entity, type SyncData } from './SyncEngine';
import { hashBytes } from './S3Provider';
import { isConflict, type SyncProvider } from './SyncProvider';
/** Protocol 3: content/history are immutable objects, not one remote file per block. */
export class ObjectCodec {
  readonly metrics = { reads: 0, writes: 0, readBytes: 0, writtenBytes: 0, cacheHits: 0 };
  private envelopeCache = new Map<string, { hash: string; bytes: Uint8Array }>();
  private envelopeCacheBytes = 0;
  constructor(private readonly db: SQLiteDatabase, private readonly target: string) {}
  private bundle(key: string, value: SyncData) {
    const parts = new Map<string, Uint8Array>();
    const part = (data: unknown) => { const bytes = strToU8(stableJson(data)), hash = hashBytes(bytes); parts.set(hash, bytes); return { object: hash }; };
    const envelopePart = (text: string) => {
      let cached = this.envelopeCache.get(text);
      if (!cached) {
        const bytes = strToU8(stableJson(JSON.parse(text))); cached = { hash: hashBytes(bytes), bytes };
        if (bytes.length < 8 * 1024 * 1024) {
          this.envelopeCache.set(text,cached); this.envelopeCacheBytes += bytes.length + text.length * 2;
          while (this.envelopeCacheBytes > 16 * 1024 * 1024 && this.envelopeCache.size) {
            const key = this.envelopeCache.keys().next().value!; const old = this.envelopeCache.get(key)!;
            this.envelopeCacheBytes -= old.bytes.length + key.length * 2; this.envelopeCache.delete(key);
          }
        }
      }
      parts.set(cached.hash,cached.bytes); return { object: cached.hash };
    };
    const row = (record: any) => record ? { ...record, envelope: envelopePart(record.envelope) } : null;
    const payload = key.startsWith('document/') ? { ...value, content: row(value.content), published: row(value.published), revisions: value.revisions.map((revision: any) => part(row(revision))) } : value;
    return { parts, wire: { format: 'shiye-objects', version: 3, key, payload } };
  }
  encode(key: string, value: SyncData): Entity {
    const { wire } = this.bundle(key, value), encoded = entity(key, wire);
    return { ...encoded, value };
  }
  async upload(item: Entity, provider: SyncProvider) {
    const { parts } = this.bundle(item.key, item.value);
    // Sequential bounded working set; content is shared by current, published and history rows.
    for (const [hash, bytes] of parts) {
      const receipt = `objectReceipt:${this.target}:${hash}`;
      const known = await this.db.getFirstAsync('SELECT key FROM preferences WHERE key=?', receipt);
      if (known) continue;
      const key = `objects/${hash}.json`;
      try { await provider.write(key, bytes, { ifNoneMatch: true }); this.metrics.writes++; this.metrics.writtenBytes += bytes.length; }
      catch (error) { if (!isConflict(error)) throw error; if (await payloadHash((await provider.read(key)).bytes) !== hash) throw new Error('远端历史对象损坏'); }
      await this.db.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO NOTHING', receipt, 'true');
      await this.db.runAsync('INSERT OR IGNORE INTO sync_object_cache VALUES(?,?)', hash, strFromU8(bytes));
    }
  }
  async load(key: string, hash: string, provider: SyncProvider, verifyRemote = false): Promise<Entity> {
    let total = 0;
    const read = async (id: string) => {
      if (!validHash(id)) throw new Error('内容对象地址无效');
      const cached = await this.db.getFirstAsync<{ payload: string }>('SELECT payload FROM sync_object_cache WHERE hash=?', id);
      const local = !verifyRemote && cached ? strToU8(cached.payload) : undefined;
      let bytes: Uint8Array;
      if (local && await payloadHash(local) === id) {
        bytes = local;
        this.metrics.cacheHits++;
      } else {
        bytes = (await provider.read(`objects/${id}.json`)).bytes;
        this.metrics.reads++;
        this.metrics.readBytes += bytes.length;
        if (total + bytes.length > 192 * 1024 * 1024 || await payloadHash(bytes) !== id) throw new Error('内容对象校验失败或超过容量限制');
      }
      total += bytes.length;
      if (total > 192 * 1024 * 1024) throw new Error('内容对象校验失败或超过容量限制');
      const payload = strFromU8(bytes), value = JSON.parse(payload);
      if (!cached) await this.db.runAsync('INSERT OR IGNORE INTO sync_object_cache VALUES(?,?)', id, payload);
      return value;
    };
    const root = await read(hash);
    if (root?.format !== 'shiye-objects' || root.version !== 3 || root.key !== key || !root.payload) throw new Error('同步对象版本不兼容，请升级应用');
    const value = root.payload;
    if (key.startsWith('document/')) {
      const inflate = async (row: any) => row ? { ...row, envelope: stableJson(await read(row.envelope?.object)) } : null;
      value.content = await inflate(value.content); value.published = await inflate(value.published);
      if (!Array.isArray(value.revisions) || value.revisions.length > 100000) throw new Error('历史索引无效或过大');
      const history = [];
      for (const ref of value.revisions) history.push(await inflate(await read(ref?.object)));
      value.revisions = history;
    }
    const decoded = this.encode(key, value);
    if (decoded.hash !== hash) throw new Error('内容重组校验失败');
    return decoded;
  }
}
