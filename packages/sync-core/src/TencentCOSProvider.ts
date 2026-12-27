import { payloadHash } from './payloadHash';
import { randomUUID } from '@yumo/core/ports.ts';
import { strToU8 } from 'fflate';
import { hashBytes, S3Provider, type S3Config, type S3Secrets } from './S3Provider';
import { normalizePrefix, type SyncFetch } from './http';
import type { RemoteObject } from './SyncProvider';
import { isConflict, isMissing, type SyncProvider, type WriteCondition } from './SyncProvider';

/** Every key is content addressed. Concurrent successful PUTs of one key have identical bytes. */
export class TencentCOSProvider implements SyncProvider {
  readonly journalV2 = true;
  private readonly raw: S3Provider;
  constructor(private readonly config: S3Config, private readonly secrets: S3Secrets, private readonly fetcher: SyncFetch, private readonly signal?: AbortSignal) {
    this.raw = new S3Provider({ ...config, vendor: 'tencent', prefix: [normalizePrefix(config.prefix), 'cos-v2'].filter(Boolean).join('/') }, secrets, fetcher, signal);
  }
  // Only trust a complete listing for absent keys. Existing objects still require
  // a verified receipt or a full hash check. A partial listing disables the shortcut.
  private readonly listed = new Map<string, RemoteObject | null>();
  async prepareWrites(keys: string[]) {
    this.listed.clear();
    for (const prefix of ['assets/', 'objects/']) {
      const wanted = new Set(keys.filter(key => key.startsWith(prefix)));
      if (!wanted.size) continue;
      const seen = new Set<string>();
      let cursor: string | undefined;
      try {
        do {
          const page = await this.list(prefix, cursor);
          for (const item of page.objects) if (wanted.delete(item.key)) this.listed.set(item.key, item);
          cursor = page.cursor;
          if (cursor && (seen.has(cursor) || seen.size >= 16)) break;
          if (cursor) seen.add(cursor);
        } while (cursor && wanted.size);
        if (!cursor) for (const key of wanted) this.listed.set(key, null);
      } catch (error) {
        if (this.signal?.aborted) throw error;
        // Some buckets grant listing only on the journal prefix. Fall back to GET.
      }
    }
  }
  async matches(key: string, tag: string, size: number) {
    const entry = this.listed.get(key);
    if (entry === undefined) return this.raw.matches(key, tag, size);
    return !!entry && entry.etag === tag && entry.size === size;
  }
  async read(key: string) {
    if (key === 'manifest.json') throw new Error('腾讯云独立变更记录不使用共享索引，请使用新版同步引擎');
    return this.raw.read(key);
  }
  async write(key: string, bytes: Uint8Array, condition?: WriteCondition) {
    if (condition?.ifMatch) throw new Error('腾讯云变更记录不允许覆盖更新');
    const match = /^(?:objects|changes)\/([a-f0-9]{64})\.json$|^assets\/([a-f0-9]{64})$/.exec(key);
    const hash = match?.[1] ?? match?.[2];
    if (!hash || await payloadHash(bytes) !== hash) throw new Error('腾讯云上传对象的名称与内容哈希不一致，未上传');
    const verify = async (object: { bytes: Uint8Array; etag: string }) => {
      if (await payloadHash(object.bytes) !== hash) throw new Error('腾讯云远端不可变对象哈希不符，已停止同步');
      return { etag: object.etag };
    };
    const absent = this.listed.get(key) === null;
    this.listed.delete(key);
    if (!absent) {
      try { return verify(await this.raw.read(key)); } catch (error) { if (!isMissing(error)) throw error; }
    }
    try {
      const result = await this.raw.write(key, bytes, { ifNoneMatch: true });
      // A plain ETag is not proof of SHA-256 integrity. Keep readback for servers
      // without an explicit complete-object checksum, and always verify commits.
      if (result.checksum && !key.startsWith('changes/') && typeof btoa === 'function') {
        const expected = btoa(String.fromCharCode(...hash.match(/../g)!.map(hex => parseInt(hex, 16))));
        if (result.checksum === expected) return { etag: result.etag };
      }
    } catch (error) { if (!isConflict(error)) throw error; }
    return verify(await this.raw.read(key));
  }
  list(prefix: string, cursor?: string) { return this.raw.list(prefix, cursor); }
  async delete(): Promise<void> { throw new Error('腾讯云同步记录与附件不允许远端删除'); }
  async checkConnection() {
    const probe = new TencentCOSProvider({ ...this.config, prefix: [normalizePrefix(this.config.prefix), 'probes', randomUUID()].filter(Boolean).join('/') }, this.secrets, this.fetcher, this.signal);
    const values = [strToU8('cos-independent-record-first'), strToU8('cos-independent-record-second')];
    const keys = values.map(value => `changes/${hashBytes(value)}.json`);
    let failure: unknown;
    try {
      await Promise.all(values.map((value, index) => probe.write(keys[index], value, { ifNoneMatch: true })));
      for (let index = 0; index < keys.length; index++) {
        if (hashBytes((await probe.read(keys[index])).bytes) !== hashBytes(values[index])) throw new Error(`腾讯云独立记录 ${index + 1} 上传后内容校验失败`);
      }
      const listed = new Set<string>(), seen = new Set<string>(); let cursor: string | undefined;
      do {
        const page = await probe.list('changes/', cursor); for (const item of page.objects) listed.add(item.key); cursor = page.cursor;
        if (cursor && seen.has(cursor)) throw new Error('腾讯云测试列表分页标记重复');
        if (cursor) seen.add(cursor);
      } while (cursor);
      if (keys.some(key => !listed.has(key))) throw new Error('腾讯云列表未返回刚上传的独立记录，请稍后重试；若持续出现，请检查 GetBucket 权限和 Endpoint');
    } catch (error) { failure = error; }
    // Only this random probe namespace is deleted. Actual changes/history are immutable.
    for (const key of keys) {
      try { await probe.raw.delete(key); } catch (error) { if (!failure) failure = new Error(`腾讯云测试文件清理失败，请检查 DeleteObject 权限：${error instanceof Error ? error.message : '系统未提供详情'}`); }
    }
    if (failure) throw failure;
  }
}
