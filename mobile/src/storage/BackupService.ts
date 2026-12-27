import {mobilePartReader} from './attachments';
import {partMime} from '@yumo/sync-core/attachments.ts';
import { stopSyncBeforeRestore } from '../sync/SyncService';
import { Directory, File, Paths } from 'expo-file-system';
import { deserializeDatabaseAsync } from 'expo-sqlite';
import { CryptoDigestAlgorithm, digest, randomUUID } from 'expo-crypto';
import { initializeDatabase } from './database';
import { readBackupSnapshot, replaceBackupSnapshot, prepareSerializedDatabase } from './BackupSnapshot';
import { strToU8 } from 'fflate';
import { extractArchive, writeArchive, type ArchiveEntry } from './ArchiveIO';
import * as Sharing from 'expo-sharing';
import type { DocumentRepository } from './DocumentRepository';
let working = false;
// A consistent SQLite snapshot, including all original payloads, revisions and hidden data.
export class BackupService {
  constructor(private readonly repo: DocumentRepository) {}
  private directory() { const dir = new Directory(Paths.document, 'backups'); dir.create({ idempotent: true, intermediates: true }); return dir; }
  list() { return this.directory().list().filter((file): file is File => file instanceof File && file.name.endsWith('.zip')).sort((a, b) => b.name.localeCompare(a.name)); }
  async create(preserve = false,fetchMissing=true) {
    if (working) throw new Error('备份任务正在进行，请稍后重试');
    working = true; try { return await this.snapshot(preserve,fetchMissing); } finally { working = false; }
  }
  private async snapshot(preserve = false,fetchMissing=true) {
    const db = await this.repo.db.serializeAsync();
    const repo = this.repo;
    async function* entries(): AsyncGenerator<ArchiveEntry> {
      yield { name: 'shiye.db', bytes: db };
      yield { name: '说明.txt', bytes: strToU8('浮光笔记本地完整备份：SQLite 数据库及 assets 原始附件。包括回收站、版本和本地偏好。请妥善保存。可在浮光笔记“备份与恢复”页面恢复。') };
      const read=mobilePartReader(repo,fetchMissing);
      const assets = await repo.db.getAllAsync<{ relative_path: string; mime:string; hash:string; size:number }>('SELECT relative_path,mime,hash,size FROM assets');
      for (const asset of assets) {
        if (!/^assets\/[a-f0-9]{64}$/.test(asset.relative_path)) throw new Error('附件路径无效');
        if(asset.mime===partMime){
          if(asset.relative_path!=='assets/'+asset.hash)throw Error('附件路径无效');
          await read(asset.hash,asset.size);
        }
        const file = new File(Paths.document, asset.relative_path);
        if (!file.exists) throw new Error(`附件缺失，未生成不完整备份：${asset.relative_path}`);
        yield { name: asset.relative_path, file };
      }
    }
    const file = new File(this.directory(), `shiye-${preserve ? "upgrade-" : ""}${new Date().toISOString().replace(/[:.]/g, '-')}.zip`);
    await writeArchive(file, entries());
    for (const expired of this.list().filter(file => !file.name.startsWith("shiye-upgrade-")).slice(7)) expired.delete();
    await this.repo.setPreference('lastBackup', Date.now());
    await this.repo.setPreference('backupError', '');
    return file;
  }
  async share(file: File) { if (!await Sharing.isAvailableAsync()) throw new Error('此设备不支持系统分享'); await Sharing.shareAsync(file.uri, { mimeType: 'application/zip', dialogTitle: '保存浮光笔记备份' }); }
  async restore(file: File) {
    await stopSyncBeforeRestore();
    if (working) throw new Error('备份任务正在进行，请稍后重试');
    working = true;
    let extracted: Awaited<ReturnType<typeof extractArchive>> | undefined;
    let source: Awaited<ReturnType<typeof deserializeDatabaseAsync>> | undefined;
    try {
      extracted = await extractArchive(file, { maxCompressed: 256 * 1024 * 1024, maxTotal: 512 * 1024 * 1024, maxEntry: 512 * 1024 * 1024, include: name => name === 'shiye.db' || /^assets\/[a-f0-9]{64}$/.test(name) });
      const files = extracted.files;
      if (!files['shiye.db']) throw new Error('这不是浮光笔记完整备份');
      source = await deserializeDatabaseAsync(prepareSerializedDatabase(await files['shiye.db'].bytes()));
      await initializeDatabase(source, false);
      const snapshot = await readBackupSnapshot(source, this.repo.db);
      for (const row of snapshot.find(t => t.table === 'assets')?.rows ?? []) {
        const path = String(row.relative_path), hash = String(row.hash), asset = files[path];
        if (!/^assets\/[a-f0-9]{64}$/.test(path) || path !== `assets/${hash}` || !asset) throw new Error('备份缺少附件或路径无效');
        const actual = Array.from(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, await asset.bytes())), b => b.toString(16).padStart(2, '0')).join('');
        if (actual !== hash) throw new Error('备份附件校验失败');
      }
      // Keep a recovery copy of the current database before any replacement.
      await this.snapshot();
      const directory = new Directory(Paths.document, 'assets'); directory.create({ idempotent: true, intermediates: true });
      for (const row of snapshot.find(t => t.table === 'assets')?.rows ?? []) {
        const target = new File(Paths.document, String(row.relative_path));
        const expectedHash = String(row.hash);
        const currentHash = target.exists ? Array.from(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, await target.bytes())), b => b.toString(16).padStart(2, '0')).join('') : '';
        if (currentHash === expectedHash) continue;
        const temporaryUri = new File(directory, `${randomUUID()}.tmp`).uri;
        try {
          const temporary = new File(temporaryUri);
          await files[String(row.relative_path)].copy(temporary);
          await temporary.move(target, { overwrite: true });
        } finally { const leftover = new File(temporaryUri); if (leftover.exists) leftover.delete(); }
      }
      await this.repo.db.withExclusiveTransactionAsync(async tx => {
        await replaceBackupSnapshot(tx, snapshot);
        // Restoring a local backup is not permission to immediately replace it
        // with a newer remote state or replay cloud tombstones.
        await tx.runAsync("DELETE FROM preferences WHERE key='activeSync' OR key LIKE 'syncBase:%' OR key LIKE 'syncJournal:%' OR key LIKE 'syncStatus:%'");
        const configurations = await tx.getAllAsync<{ key: string; value: string }>("SELECT key,value FROM preferences WHERE key IN ('syncConfiguration:s3','syncConfiguration:webdav')");
        for (const row of configurations) {
          try { const value = JSON.parse(row.value); value.autoSync = false; await tx.runAsync('UPDATE preferences SET value=? WHERE key=?', JSON.stringify(value), row.key); }
          catch { await tx.runAsync('DELETE FROM preferences WHERE key=?', row.key); }
        }
      });
    } finally { try { await source?.closeAsync(); } finally { extracted?.dispose(); working = false; } }
  }
  async dailyIfEnabled() {
    if (working) return;
    if (!await this.repo.preference('autoBackup', false)) return;
    const previous = await this.repo.preference('lastBackup', 0);
    if (new Date(previous).toDateString() !== new Date().toDateString()) await this.create(false,false);
  }
}
