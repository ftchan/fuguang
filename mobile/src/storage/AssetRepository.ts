import { serializeDatabaseWrites } from './databaseWrites';
import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID, digest, CryptoDigestAlgorithm } from 'expo-crypto';
import type { SQLiteDatabase } from '@yumo/core/ports.ts';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

const thumbnails = new Map<string, Promise<string>>();

export class AssetRepository {
  private readonly db: SQLiteDatabase;
  constructor(db: SQLiteDatabase) { this.db = serializeDatabaseWrites(db); }
  async importImage(uri: string, mime = 'image/jpeg', width?: number, height?: number) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) throw new Error('不支持的图片类型');
    const source = new File(uri), bytes = await source.bytes();
    const hashBuffer = await digest(CryptoDigestAlgorithm.SHA256, bytes);
    const hash = Array.from(new Uint8Array(hashBuffer), b => b.toString(16).padStart(2, '0')).join('');
    const existing = await this.db.getFirstAsync<{ id: string }>('SELECT id FROM assets WHERE hash=?', hash);
    const id = existing?.id ?? randomUUID(), relative = `assets/${hash}`;
    const directory = new Directory(Paths.document, 'assets');
    directory.create({ idempotent: true, intermediates: true });
    const temporary = new File(directory, `${randomUUID()}.tmp`), target = new File(Paths.document, relative);
    if (existing && target.exists) return existing.id;
    const temporaryUri = temporary.uri;
    try {
      await source.copy(temporary);
      if (!target.exists) await temporary.move(target);
      if (!existing) await this.db.runAsync('INSERT INTO assets VALUES(?,?,?,?,?,?,?,?)', id, hash, mime, bytes.length, relative, width ?? null, height ?? null, Date.now());
      return id;
    } finally { const leftover = new File(temporaryUri); if (leftover.exists) leftover.delete(); }
  }
  async dataUrl(id: string) {
    const row = await this.db.getFirstAsync<{ relative_path: string; mime: string }>('SELECT relative_path,mime FROM assets WHERE id=?', id);
    if (!row) throw new Error('图片附件不存在');
    const file = new File(Paths.document, row.relative_path);
    return `data:${row.mime};base64,${await file.base64()}`;
  }
  async localImage(id: string): Promise<{ uri: string; thumbnail: string }> {
    const row = await this.db.getFirstAsync<{ relative_path: string; hash: string; width: number | null; height: number | null }>('SELECT relative_path,hash,width,height FROM assets WHERE id=?', id);
    if (!row || !/^assets\/[a-f0-9]{64}$/.test(row.relative_path)) throw new Error('图片附件不存在');
    const source = new File(Paths.document, row.relative_path);
    if (!source.exists) throw new Error('图片附件不存在');
    const directory = new Directory(Paths.cache, 'memo-thumbnails-v1');
    directory.create({ idempotent: true, intermediates: true });
    const target = new File(directory, `${row.hash}.jpg`);
    if (target.exists) return { uri: source.uri, thumbnail: target.uri };
    let pending = thumbnails.get(row.hash);
    if (!pending) {
      pending = (async () => {
        const size = row.width && row.height ? Math.min(360, Math.max(row.width, row.height)) : 360;
        const result = await manipulateAsync(source.uri, [{ resize: row.height && row.width && row.height > row.width ? { height: size } : { width: size } }], { format: SaveFormat.JPEG, compress: .75 });
        const temporary = new File(result.uri);
        const temporaryUri = temporary.uri;
        try { if (!target.exists) await temporary.move(target); }
        finally { const leftover = new File(temporaryUri); if (leftover.exists) leftover.delete(); }
        return target.uri;
      })().finally(() => { thumbnails.delete(row.hash); });
      thumbnails.set(row.hash, pending);
    }
    // A failed or evicted cache must never prevent reading the original image.
    return { uri: source.uri, thumbnail: await pending.catch(() => source.uri) };
  }
  async resolve(ids: string[]) {
    const result: Record<string, string> = {};
    const pending = [...new Set(ids)];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, pending.length) }, async () => {
      while (next < pending.length) {
        const id = pending[next++];
        try { result[id] = await this.dataUrl(id); } catch { /* Preserve broken references. */ }
      }
    }));
    return result;
  }
}
