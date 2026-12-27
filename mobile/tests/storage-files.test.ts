import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
let native: any;
let runtime: any, temporary: string;
before(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'shiye-files-'));
  await build({ stdin: { contents: `import './src/storage/sharedRuntime.native'; export * from './tests/support/native-files'; export { extractArchive, writeArchive } from './src/storage/ArchiveIO'; export { beginEditing } from './src/editor/editingActivity'; export * from './src/sync/SyncEngine'; export { TencentCOSProvider } from './src/sync/TencentCOSProvider'; export { saveConfiguration, loadConfiguration, syncNow, syncSelected, useSyncRuntime, cancelSync } from './src/sync/SyncService'; export { SQLiteSyncStore } from './src/sync/SQLiteSyncStore'; export { SyncHttpError } from './src/sync/SyncProvider'; export { MarkdownCodec } from './src/domain/MarkdownCodec'; export { DocumentRepository } from './src/storage/DocumentRepository'; export { initializeDatabase } from './src/storage/database'; export { AssetRepository } from './src/storage/AssetRepository'; export { MarkdownService } from './src/storage/MarkdownService'; export { ReadableExportService } from './src/storage/ReadableExportService'; export { BackupService } from './src/storage/BackupService';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile: join(temporary, 'runtime.mjs'), plugins: [{ name: 'native-mocks', setup(builder) { builder.onResolve({ filter: /^expo\/fetch$/ }, () => ({ path: resolve('tests/support/native-files.ts') })); builder.onResolve({ filter: /^expo-(file-system|crypto|image-manipulator|sharing|document-picker|print|sqlite|secure-store)$/ }, () => ({ path: resolve('tests/support/native-files.ts') })); } }] });
  runtime = await import(pathToFileURL(join(temporary, 'runtime.mjs')).href);
  native = runtime;
});
after(async () => { if (temporary) await rm(temporary, { recursive: true, force: true }); });
beforeEach(() => native.reset());
function assetsFixture() {
  const rows = new Map<string, any>();
  const db = {
    async getFirstAsync(sql: string, key: string) { return sql.includes('WHERE hash') ? [...rows.values()].find(row => row.hash === key) ?? null : rows.get(key) ?? null; },
    async runAsync(_: string, ...values: any[]) { const [id, hash, mime, size, relative_path, width, height] = values; assert.ok(native.files.has(`file:///documents/${relative_path}`), 'DB reference must follow completed file move'); rows.set(id, { id, hash, mime, size, relative_path, width, height }); },
  };
  return { assets: new runtime.AssetRepository(db), rows, db };
}
test('asset import awaits copy/move and preserves the moved original during cleanup', async () => {
  const { assets, rows } = assetsFixture();
  native.files.set('file:///source.png', new Uint8Array([1, 2, 3]));
  const id = await assets.importImage('file:///source.png', 'image/png', 2000, 1000);
  const path = `file:///documents/${rows.get(id).relative_path}`;
  assert.deepEqual(native.files.get(path), new Uint8Array([1, 2, 3]));
  assert.equal(await assets.importImage('file:///source.png', 'image/png'), id);
  assert.equal(rows.size, 1);
  assert.ok(![...native.files.keys()].some(path => path.endsWith('.tmp')));
  // Reimport repairs an already-indexed but missing original, retaining its ID.
  native.files.delete(path);
  assert.equal(await assets.importImage('file:///source.png', 'image/png'), id);
  assert.ok(native.files.has(path));
});
test('failed file operations never create asset rows and clean temporary files', async () => {
  for (const fault of ['copy', 'move'] as const) {
    const { assets, rows } = assetsFixture();
    native.files.set('file:///source.png', new Uint8Array([1])); native.faults[fault] = true;
    await assert.rejects(assets.importImage('file:///source.png', 'image/png'), /failed/);
    native.faults[fault] = false;
    assert.equal(rows.size, 0);
    assert.ok(![...native.files.keys()].some(path => path.endsWith('.tmp')));
  }
});
test('thumbnail cache survives URI mutation, regenerates after eviction and falls back on failure', async () => {
  const { assets } = assetsFixture(); native.files.set('file:///source.png', new Uint8Array([1]));
  const id = await assets.importImage('file:///source.png', 'image/png', 2000, 1000);
  const [first, parallel] = await Promise.all([assets.localImage(id), assets.localImage(id)]);
  assert.equal(first.thumbnail, parallel.thumbnail); assert.ok(native.files.has(first.uri)); assert.ok(native.files.has(first.thumbnail));
  native.files.delete(first.thumbnail);
  assert.ok(native.files.has((await assets.localImage(id)).thumbnail));
  native.files.delete(first.thumbnail); native.faults.write = true;
  assert.equal((await assets.localImage(id)).thumbnail, first.uri);
});
const document = { id: 'note', title: '测试', presentation: 'note', updatedAt: 0, content: { type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '正文' }] }] } } };
test('Markdown/HTML exports finish writing before opening system sharing and propagate disk errors', async () => {
  const repo = { list: async () => [document], async *iterate() { yield document; }, db: {} };
  await new runtime.MarkdownService(repo).exportDocuments();
  await new runtime.ReadableExportService(repo).export('html');
  assert.equal(native.shares.length, 2);
  native.faults.write = true;
  await assert.rejects(new runtime.MarkdownService(repo).exportDocuments(), /disk full/);
  await assert.rejects(new runtime.ReadableExportService(repo).export('html'), /disk full/);
  assert.equal(native.shares.length, 2);
});
test('ZIP image import writes extracted image before reading it into private assets', async () => {
  const { db, rows } = assetsFixture();
  const zip = zipSync({ 'note.md': strToU8('![图片](image.png)'), 'image.png': new Uint8Array([1, 2, 3]) });
  native.files.set('file:///import.zip', zip);
  native.picked.value = { canceled: false, assets: [{ name: 'import.zip', uri: 'file:///import.zip' }] };
  let imported: any;
  const repo = { db, create: async (_: any, __: any, ___: any, content: any) => { imported = content; return 'note'; } };
  assert.equal((await new runtime.MarkdownService(repo).importFiles()).count, 1);
  assert.equal(rows.size, 1); assert.match(JSON.stringify(imported), /assetId/);
});
test('backup retention and success preferences only run after completed file write', async () => {
  const saved: string[] = [];
  const repo = { db: { serializeAsync: async () => new Uint8Array([1]), getAllAsync: async () => [] }, setPreference: async (key: string) => { saved.push(key); } };
  for (let i = 0; i < 7; i++) native.files.set(`file:///documents/backups/shiye-2000-${i}.zip`, new Uint8Array([i]));
  native.faults.write = true;
  await assert.rejects(new runtime.BackupService(repo).create(), /disk full/);
  assert.equal(saved.length, 0); assert.equal(native.files.size, 7);
  native.faults.write = false;
  const result = await new runtime.BackupService(repo).create();
  assert.ok(native.files.has(result.uri)); assert.equal(native.files.size, 7);
  assert.deepEqual(saved, ['lastBackup', 'backupError']);
});

test('streamed archives roundtrip compressed data and original file bytes across chunks', async () => {
  const body = new Uint8Array(90000).fill(65), image = new Uint8Array(70000).map((_, i) => i % 251);
  native.files.set('file:///original.png', image);
  const target = new native.File('file:///result.zip');
  async function* entries() { yield { name: 'note.md', bytes: body }; yield { name: 'assets/image', file: new native.File('file:///original.png') }; }
  await runtime.writeArchive(target, entries());
  const result = await runtime.extractArchive(target, { maxCompressed: 200000, maxTotal: 200000, maxEntry: 100000, include: () => true });
  assert.deepEqual(await result.files['note.md'].bytes(), body);
  assert.deepEqual(await result.files['assets/image'].bytes(), image);
  const paths = Object.values(result.files).map((file: any) => file.uri);
  result.dispose(); assert.ok(paths.every(path => !native.files.has(path)));
  assert.ok(native.files.has('file:///original.png'));
});
test('truncated and oversized ZIPs are rejected and their extraction cache is removed', async () => {
  const archive = zipSync({ 'large.md': new Uint8Array(50000).fill(65) });
  native.files.set('file:///broken.zip', archive.slice(0, -1));
  const options = { maxCompressed: 100000, maxTotal: 1000, maxEntry: 1000, include: () => true };
  await assert.rejects(runtime.extractArchive(new native.File('file:///broken.zip'), options), /不完整|无效/);
  native.files.set('file:///large.zip', archive);
  await assert.rejects(runtime.extractArchive(new native.File('file:///large.zip'), options), /过大/);
  assert.ok(![...native.files.keys()].some((path: string) => path.includes('/extract-')));
  // Streaming ZIP local headers omit sizes. Actual decoded bytes are bounded too.
  async function* entries() { yield { name: 'large.md', bytes: new Uint8Array(50000).fill(65) }; }
  const streaming = new native.File('file:///stream.zip'); await runtime.writeArchive(streaming, entries());
  await assert.rejects(runtime.extractArchive(streaming, options), /过大/);
  assert.ok(![...native.files.keys()].some((path: string) => path.includes('/extract-')));
});
test('stream write failure removes only the temporary archive and preserves previous backups', async () => {
  const target = new native.File('file:///new.zip'); native.files.set('file:///old.zip', new Uint8Array([7]));
  async function* entries() { native.faults.write = true; yield { name: 'note.md', bytes: strToU8('正文') }; }
  await assert.rejects(runtime.writeArchive(target, entries()), /disk full/);
  assert.deepEqual([...native.files.keys()], ['file:///old.zip']);
});
test('duplicate entry names cancel export instead of silently replacing content', async () => {
  const target = new native.File('file:///new.zip');
  async function* entries() { yield { name: 'note.md', bytes: strToU8('第一篇') }; yield { name: 'note.md', bytes: strToU8('第二篇') }; }
  await assert.rejects(runtime.writeArchive(target, entries()), /重复文件名/);
  assert.equal(native.files.size, 0);
});

test('complete backup service restores real SQLite, history and assets, and rolls back on copy failure', async () => {
  const source = native.makeSQLite(), destination = native.makeSQLite();
  try {
    await runtime.initializeDatabase(source); await runtime.initializeDatabase(destination);
    const original = new runtime.DocumentRepository(source), restored = new runtime.DocumentRepository(destination);
    native.files.set('file:///image.png', new Uint8Array([1, 2, 3, 4]));
    const asset = await new runtime.AssetRepository(source).importImage('file:///image.png', 'image/png');
    const body = (text: string) => ({ type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, { type: 'image', attrs: { assetId: asset, src: `asset://${asset}` } }] } });
    const library = await original.putLibrary('恢复知识库'), group = await original.createGroup(library, '节点');
    const id = await original.create('note', library, '发布版', body('发布正文'));
    await original.moveDocument(id, library, group); await original.publish(id, 1);
    await original.save(id, 1, '草稿版', body('草稿正文')); await original.metadata(id, { tags: ['恢复标签'] });
    await original.setPreference('name', '备份昵称');
    const archive = await new runtime.BackupService(original).create();
    const old = await restored.create('memo', 'inbox', '当前数据', body('当前正文'));
    const row = await source.getFirstAsync('SELECT * FROM assets WHERE id=?', asset);
    const path = `file:///documents/${row.relative_path}`;
    // Recreate a partial file left by an older failed restore. Restore must repair it.
    native.files.set(path, new Uint8Array([0])); native.faults.copy = true;
    await assert.rejects(new runtime.BackupService(restored).restore(archive), /copy failed/);
    assert.notEqual(await restored.get(old), null); assert.equal(await restored.get(id), null);
    assert.ok(![...native.files.keys()].some((key: string) => key.endsWith('.tmp')));
    native.faults.copy = false;
    await new runtime.BackupService(restored).restore(archive);
    assert.equal(await restored.get(old), null); assert.equal((await restored.get(id)).title, '草稿版');
    assert.equal((await restored.published(id)).title, '发布版');
    assert.deepEqual((await restored.get(id)).tags, ['恢复标签']);
    assert.equal(await restored.preference('name', ''), '备份昵称');
    assert.equal((await restored.directory(library)).find((entry: any) => entry.documentId === id).parentId, group);
    assert.equal((await destination.getAllAsync('SELECT * FROM revisions WHERE document_id=?', id)).length, 2);
    assert.deepEqual(native.files.get(path), new Uint8Array([1, 2, 3, 4]));
    assert.deepEqual(await destination.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { await source.closeAsync(); await destination.closeAsync(); }
});

test('Marked 18 tight/loose task lists retain checked states without literal or duplicate checkboxes', async () => {
  for (const source of ['- [ ] pending\n- [x] finished **task**\n', '- [ ] pending\n\n- [x] finished **task**\n\n- ordinary\n']) {
    const codec = new runtime.MarkdownCodec();
    const decoded = await codec.decode(source);
    assert.deepEqual(decoded.report.warnings, []);
    const tasks = decoded.content.payload.content.find((node: any) => node.type === 'taskList');
    assert.deepEqual(tasks.content.map((node: any) => node.attrs.checked), [false, true]);
    const json = JSON.stringify(tasks); assert.ok(!json.includes('"text":"[ ]')); assert.ok(!json.includes('"text":"[x]'));
    const exported = codec.encode(decoded.content, () => '').markdown;
    assert.equal((exported.match(/\[ \]/g) ?? []).length, 1);
    assert.equal((exported.match(/\[x\]/g) ?? []).length, 1);
    assert.ok(exported.includes('**task**'));
    const roundtrip = await codec.decode(exported);
    assert.deepEqual(roundtrip.report.warnings, []);
  }
});

class Cloud {
  objects = new Map<string, { bytes: Uint8Array; etag: string }>();
  writes: string[] = []; version = 0; conflictManifest = 0;
  beforeManifest?: () => Promise<void>;
  async read(key: string) { const value = this.objects.get(key); if (!value) throw new runtime.SyncHttpError(404); return { bytes: value.bytes.slice(), etag: value.etag }; }
  async write(key: string, value: Uint8Array, condition?: { ifMatch?: string; ifNoneMatch?: boolean }) {
    if (key === 'manifest.json' && this.beforeManifest) { const callback = this.beforeManifest; this.beforeManifest = undefined; await callback(); }
    if (key === 'manifest.json' && this.conflictManifest) { this.conflictManifest--; throw new runtime.SyncHttpError(412); }
    const old = this.objects.get(key);
    if ((condition?.ifNoneMatch && old) || (condition?.ifMatch && condition.ifMatch !== old?.etag)) throw new runtime.SyncHttpError(412);
    const etag = `"version-${++this.version}"`; this.objects.set(key, { bytes: value.slice(), etag }); this.writes.push(key); return { etag };
  }
  async delete(key: string) { this.objects.delete(key); }
  async list() { return { objects: [...this.objects].map(([key, value]) => ({ key, etag: value.etag, size: value.bytes.length })) }; }
}
async function device(name: string) {
  const db = native.makeSQLite(); await runtime.initializeDatabase(db);
  const repo = new runtime.DocumentRepository(db), store = new runtime.SQLiteSyncStore(repo, 'test-target');
  return { db, repo, store, async run(cloud: any) { native.Paths.document = `file:///${name}`; return new runtime.SyncEngine(cloud, store).run(); } };
}
const rich = (text: string) => ({ type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });
test('长文扫描命中缓存后保持字节一致，未改动文档复用，父节点消失时仍修复目录', async () => {
  const local = await device('sync-scan');
  try {
    const library = await local.repo.putLibrary('临时库');
    const group = await local.repo.createGroup(library, '临时分组');
    const id = await local.repo.create('note', library, '正文', rich('内容'.repeat(4096)));
    await local.repo.moveDocument(id, library, group);
    const key = 'document/' + id;
    const original = (await local.store.scan()).get(key);
    const cached = await local.store.scan();
    const item = cached.get(key);
    assert.deepEqual(item.bytes, original.bytes);
    assert.equal(item.hash, createHash('sha256').update(original.bytes).digest('hex'));
    const merged = new Map(cached);
    local.store.normalize(merged, cached);
    assert.equal(merged.get(key), item);
    merged.delete('group/' + group);
    local.store.normalize(merged, cached);
    assert.equal(merged.get(key).value.directory.parent_id, null);
    assert.equal(item.value.directory.parent_id, group);
    assert.notEqual(merged.get(key).hash, item.hash);
  } finally { await local.db.closeAsync(); }
});
test('two SQLite devices sync libraries, nested groups, published/draft history and unknown formats; repeat is a no-op', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const library = await left.repo.putLibrary('跨设备库'), group = await left.repo.createGroup(library, '一级'), child = await left.repo.createGroup(library, '二级', group);
    const id = await left.repo.create('note', library, '发布标题', rich('发布正文')); await left.repo.moveDocument(id, library, child); await left.repo.publish(id, 1);
    await left.repo.save(id, 1, '未发布标题', rich('未发布正文'));
    const future = await left.repo.create('note', library, '未来类型', { type: 'future', schemaVersion: 99, payload: { type: 'future-node', attrs: { preserved: '原始载荷' } } });
    await left.run(cloud); await right.run(cloud);
    assert.equal((await right.repo.get(id)).title, '未发布标题'); assert.equal((await right.repo.published(id)).title, '发布标题');
    assert.equal((await right.repo.directory(library)).find((entry: any) => entry.documentId === id).parentId, child);
    assert.deepEqual((await right.repo.get(future)).content, (await left.repo.get(future)).content);
    assert.equal((await right.db.getAllAsync('SELECT * FROM revisions WHERE document_id=?', id)).length, 2);
    const writes = cloud.writes.length, result = await left.run(cloud);
    assert.equal(result.uploaded, 0); assert.equal(result.downloaded, 0); assert.equal(cloud.writes.length, writes);
    assert.deepEqual(await right.db.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('concurrent document edits preserve both copies, then converge without spurious library conflicts', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const id = await left.repo.create('note', 'inbox', '原始', rich('原始')); await left.run(cloud); await right.run(cloud);
    await left.repo.save(id, 1, '左侧修改', rich('左侧正文')); await right.repo.save(id, 1, '右侧修改', rich('右侧正文'));
    await left.run(cloud); const result = await right.run(cloud); assert.equal(result.conflicts, 1);
    await left.run(cloud); await right.run(cloud);
    const docs = await left.repo.list(); assert.equal(docs.length, 2);
    assert.ok(docs.some((doc: any) => doc.title === '左侧修改')); assert.ok(docs.some((doc: any) => doc.title === '右侧修改（冲突副本）'));
    assert.ok((await left.repo.list({ query: '冲突副本' })).length === 1);
    assert.equal((await left.repo.libraries()).length, 1); assert.equal((await right.repo.libraries()).length, 1);
    const noop = await right.run(cloud); assert.equal(noop.conflicts, 0); assert.equal(noop.uploaded, 0);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('asset IDs normalize by hash, deduplicate across devices and remain valid in histories', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    native.files.set('file:///source.png', new Uint8Array([7, 8, 9]));
    native.Paths.document = 'file:///left'; const a = await new runtime.AssetRepository(left.db).importImage('file:///source.png', 'image/png');
    native.Paths.document = 'file:///right'; const b = await new runtime.AssetRepository(right.db).importImage('file:///source.png', 'image/png'); assert.notEqual(a, b);
    const body = (assetId: string) => ({ ...rich('带图'), payload: { type: 'doc', content: [{ type: 'image', attrs: { assetId, src: `asset://${assetId}` } }] } });
    const idA = await left.repo.create('note', 'inbox', '左图', body(a)), idB = await right.repo.create('memo', 'inbox', '右图', body(b));
    await left.run(cloud); await right.run(cloud); await left.run(cloud);
    assert.equal((await left.db.getAllAsync('SELECT * FROM assets')).length, 1); assert.equal((await right.db.getAllAsync('SELECT * FROM assets')).length, 1);
    assert.equal((await left.repo.get(idB)).content.payload.content[0].attrs.assetId, a);
    assert.equal((await right.repo.get(idA)).content.payload.content[0].attrs.assetId, b);
    assert.equal([...cloud.objects.keys()].filter(key => key.startsWith('assets/')).length, 1);
    assert.equal((await right.run(cloud)).uploaded, 0);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('trash/restore/hard-delete propagate; a concurrent edit is preserved against deletion', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const id = await left.repo.create('note', 'inbox', '删除测试', rich('原文')); await left.run(cloud); await right.run(cloud);
    await left.repo.trashDocument(id); await left.run(cloud); await right.run(cloud); assert.ok((await right.repo.get(id)).deletedAt);
    await right.repo.restoreDocument(id); await right.run(cloud); await left.run(cloud); assert.equal((await left.repo.get(id)).deletedAt, null);
    await left.repo.trashDocument(id); await left.repo.permanentlyDelete(id);
    await right.repo.save(id, 1, '离线新内容', rich('不可丢失'));
    await left.run(cloud); const result = await right.run(cloud); assert.equal(result.conflicts, 1);
    assert.equal(await right.repo.get(id), null);
    assert.ok((await right.repo.list()).some((doc: any) => doc.title === '离线新内容（冲突副本）'));
    await left.run(cloud); assert.equal((await left.repo.list()).length, 1);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('manifest CAS retries do not duplicate conflicts or upload unchanged immutable objects', async () => {
  const left = await device('left'), cloud = new Cloud();
  try {
    await left.repo.create('memo', 'inbox', '内容', rich('正文')); cloud.conflictManifest = 1;
    const result = await left.run(cloud); assert.equal(result.conflicts, 0);
    const keys = cloud.writes.filter(key => key.startsWith('objects/')); assert.equal(keys.length, new Set(keys).size);
    assert.equal((await left.run(cloud)).uploaded, 0);
  } finally { await left.db.closeAsync(); }
});
test('an edit made during network I/O aborts local replacement and is retained for retry', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const id = await left.repo.create('note', 'inbox', '初稿', rich('初稿')); await left.run(cloud); await right.run(cloud);
    await right.repo.save(id, 1, '远端变化', rich('远端')); await right.run(cloud);
    // Force an index write to exercise the point just before local application.
    await left.repo.create('memo', 'inbox', '同时新增', rich('新增'));
    cloud.beforeManifest = async () => { await left.repo.save(id, 1, '输入中的草稿', rich('本地正在输入')); };
    assert.equal((await left.run(cloud)).pendingApply, true);
    assert.equal((await left.db.getAllAsync('SELECT * FROM sync_pending')).length,1);
    assert.equal((await left.repo.get(id)).title, '输入中的草稿');
    assert.equal(await left.store.applyPending(),true);
    await left.run(cloud);
    const titles=(await left.repo.list()).map((doc:any)=>doc.title);
    assert.ok(titles.some((title:string)=>title.startsWith('输入中的草稿')));
    assert.ok(titles.some((title:string)=>title.startsWith('远端变化')));
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('corrupted remote objects never enter the local database', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const id = await left.repo.create('note', 'inbox', '远端文档', rich('正文')); await left.run(cloud);
    const manifest = JSON.parse(new TextDecoder().decode((await cloud.read('manifest.json')).bytes));
    const key = `objects/${manifest.entries[`document/${id}`]}.json`;
    const object = cloud.objects.get(key)!; object.bytes = new TextEncoder().encode('{"corrupt":true}');
    await assert.rejects(right.run(cloud), /哈希校验失败/); assert.equal(await right.repo.get(id), null);
    assert.deepEqual(await right.store.base(), {});
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});

test('credentials stay out of SQLite and a failed destination save retains the old server/secret pair', async () => {
  const data = new Map<string, any>(); let fail = false;
  const repo = { preference: async (key: string, fallback: any) => data.get(key) ?? fallback, setPreference: async (key: string, value: any) => { if (fail) throw new Error('disk full'); data.set(key, value); } };
  Object.assign(repo, { selectedSync: async () => 'webdav', selectSyncConfiguration: async (kind: string, value: any) => repo.setPreference(`syncConfiguration:${kind}`, value) });
  const config = (url: string) => ({ kind: 'webdav', config: { url, prefix: 'shiye-v1', allowHttp: false }, autoSync: false, target: '' });
  await runtime.saveConfiguration(repo, config('https://old.example/dav/'), { username: 'old-user', password: 'old-password' });
  assert.ok(!JSON.stringify([...data]).includes('old-password'));
  fail = true;
  await assert.rejects(runtime.saveConfiguration(repo, config('https://new.example/dav/'), { username: 'new-user', password: 'new-password' }), /disk full/);
  const loaded = await runtime.loadConfiguration(repo, 'webdav');
  assert.equal(loaded.configuration.config.url, 'https://old.example/dav/'); assert.equal(loaded.credentials.password, 'old-password');
  assert.equal(native.secureItems.size, 1);
});

test('removing a library concurrently with new offline content retains the new document in inbox', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const library = await left.repo.putLibrary('并发删除库'); await left.repo.create('note', library, '旧文档', rich('旧'));
    await left.run(cloud); await right.run(cloud);
    await left.repo.trashLibrary(library); await left.repo.emptyTrash([], [library]);
    const fresh = await right.repo.create('note', library, '离线新增', rich('保留这段正文'));
    await left.run(cloud); await right.run(cloud); await left.run(cloud);
    assert.equal((await left.repo.get(fresh)).knowledgeBaseId, 'inbox');
    assert.equal((await right.repo.get(fresh)).knowledgeBaseId, 'inbox');
    assert.deepEqual(await right.db.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('in-memory editor activity prevents local sync replacement even before autosave reaches SQLite', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud(); let stop: (() => void) | undefined;
  try {
    const id = await left.repo.create('note', 'inbox', '本地原文', rich('原文')); await left.run(cloud); await right.run(cloud);
    await right.repo.save(id, 1, '远端更新', rich('远端更新')); await right.run(cloud);
    await left.repo.create('memo', 'inbox', '触发提交', rich('额外内容'));
    cloud.beforeManifest = async () => { stop = runtime.beginEditing(); };
    assert.equal((await left.run(cloud)).pendingApply,true);
    assert.equal(await left.store.applyPending(),false);
    assert.equal((await left.repo.get(id)).title, '本地原文');
    stop!(); stop = undefined;
    assert.equal(await left.store.applyPending(),true);
    assert.equal((await left.repo.get(id)).title, '远端更新');
    assert.equal((await left.db.getAllAsync('SELECT * FROM sync_pending')).length,0);
  } finally { stop?.(); await left.db.closeAsync(); await right.db.closeAsync(); }
});

test('restored SQLite configuration cannot redirect saved credentials or grant automatic synchronization', async () => {
  const data = new Map<string, any>();
  const repo = { preference: async (key: string, fallback: any) => data.get(key) ?? fallback, setPreference: async (key: string, value: any) => { data.set(key, value); } };
  Object.assign(repo, { selectedSync: async () => 'webdav', selectSyncConfiguration: async (kind: string, value: any) => repo.setPreference(`syncConfiguration:${kind}`, value) });
  await runtime.saveConfiguration(repo, { kind: 'webdav', config: { url: 'https://trusted.example/dav/', prefix: 'shiye-v1', allowHttp: false }, autoSync: false, target: '' }, { username: 'user', password: 'secret' });
  const saved = data.get('syncConfiguration:webdav');
  data.set('syncConfiguration:webdav', { ...saved, autoSync: true });
  assert.equal((await runtime.loadConfiguration(repo, 'webdav')).autoSyncAuthorized, false);
  data.set('syncConfiguration:webdav', { ...saved, config: { ...saved.config, url: 'https://other.example/dav/' } });
  assert.equal((await runtime.loadConfiguration(repo, 'webdav')).credentials, null);
});

test('sync hard-delete cleans dependents on a connection without foreign-key cascading (Expo semantics)', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const id = await left.repo.create('note', 'inbox', '级联测试', rich('正文')); await left.repo.publish(id, 1); await left.run(cloud); await right.run(cloud);
    await right.repo.recordView(id); await right.repo.saveViewState(id, { scrollTop: 100 });
    await left.repo.trashDocument(id); await left.repo.permanentlyDelete(id); await left.run(cloud);
    right.db.raw.exec('PRAGMA foreign_keys=OFF');
    await right.run(cloud);
    assert.equal(await right.repo.get(id), null);
    for (const table of ['directory_entries','document_contents','published_documents','revisions','recent_views','view_states']) assert.equal((await right.db.getAllAsync(`SELECT * FROM ${table} WHERE document_id=?`, id)).length, 0, table);
    assert.deepEqual(await right.db.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});

test('restoring a backup disables automatic sync and drops stale merge baselines while retaining local data', async () => {
  const source = native.makeSQLite(), destination = native.makeSQLite();
  try {
    await runtime.initializeDatabase(source); await runtime.initializeDatabase(destination);
    const original = new runtime.DocumentRepository(source), restored = new runtime.DocumentRepository(destination);
    const id = await original.create('note', 'inbox', '恢复的正文', rich('必须保留'));
    await original.setPreference('syncConfiguration:webdav', { kind: 'webdav', config: { url: 'https://example.com/dav/', prefix: 'app' }, autoSync: true, target: 'old' });
    await original.setPreference('activeSync', 'webdav'); await original.setPreference('syncBase:old', { [`document/${id}`]: 'old-hash' }); await original.setPreference('syncJournal:old', { version: 2, records: { stale: 'must-be-cleared' } });
    await original.setPreference('syncStatus:webdav', { state: 'success' });
    const archive = await new runtime.BackupService(original).create();
    await new runtime.BackupService(restored).restore(archive);
    assert.equal((await restored.get(id)).title, '恢复的正文');
    assert.equal(await restored.preference('activeSync', null), null);
    assert.deepEqual(await restored.preference('syncBase:old', {}), {}); assert.equal(await restored.preference('syncJournal:old', null), null);
    assert.equal(await restored.preference('syncStatus:webdav', null), null);
    assert.equal((await restored.preference('syncConfiguration:webdav', {})).autoSync, false);
  } finally { await source.closeAsync(); await destination.closeAsync(); }
});

test('Noto cover selection, recoloring and removal sync between two SQLite devices', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const id = await left.repo.putLibrary('封面', '', '#c98f5d|1f680');
    await left.run(cloud); await right.run(cloud);
    assert.equal((await right.repo.libraries()).find((item: any) => item.id === id).cover, '#c98f5d|1f680');
    await right.repo.putLibrary('封面', '', '#718994|1f680', id);
    await right.run(cloud); await left.run(cloud);
    assert.equal((await left.repo.libraries()).find((item: any) => item.id === id).cover, '#718994|1f680');
    await left.repo.putLibrary('封面', '', '#718994', id);
    await left.run(cloud); await right.run(cloud);
    assert.equal((await right.repo.libraries()).find((item: any) => item.id === id).cover, '#718994');
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});

test('directory drag positions sync while preserving subtree parents and document content', async () => {
  const left = await device('left'), right = await device('right'), cloud = new Cloud();
  try {
    const library = await left.repo.putLibrary('排序'), a = await left.repo.createGroup(library, 'A'), b = await left.repo.createGroup(library, 'B');
    const child = await left.repo.createGroup(library, '子节点', a);
    await left.db.runAsync('UPDATE directory_entries SET position=0 WHERE id=?', a); await left.db.runAsync('UPDATE directory_entries SET position=1 WHERE id=?', b);
    await left.run(cloud); await right.run(cloud);
    await left.repo.moveDirectoryEntry(b, a, true); await left.run(cloud); await right.run(cloud);
    const entries = await right.repo.directory(library);
    assert.deepEqual(entries.filter((item: any) => item.parentId === null).map((item: any) => item.id), [b,a]);
    assert.equal(entries.find((item: any) => item.id === child).parentId, a);
    await left.repo.moveDirectoryEntry(a, b, false, undefined, true); await left.run(cloud); await right.run(cloud);
    const reparented = await right.repo.directory(library);
    assert.equal(reparented.find((item: any) => item.id === a).parentId, b);
    assert.equal(reparented.find((item: any) => item.id === child).parentId, a);
    assert.deepEqual(reparented, await left.repo.directory(library));
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});

test('manual sync rejects an inactive service before accessing credentials or network', async () => {
  await assert.rejects(runtime.syncNow({ selectedSync: async () => 's3' }, 'webdav'), /切换到此同步方式/);
});

function cosCloud() {
  const files = new Map<string, Uint8Array>(), writes: string[] = [];
  let beforeCreate: (() => Promise<void>) | undefined, staleGeneration: number | undefined;
  const etag = '"cos-etag"';
  const escapeXml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const provider = new runtime.TencentCOSProvider({ vendor: 'tencent', endpoint: 'https://cos.ap-guangzhou.myqcloud.com', region: 'ap-guangzhou', bucket: 'test-1250000000', prefix: 'app', pathStyle: false, allowHttp: false }, { accessKey: 'example-id', secretKey: 'example-secret' }, async (address: string, init: RequestInit) => {
    const url = new URL(address), key = decodeURIComponent(url.pathname.slice(1)), headers = new Headers(init.headers);
    if (init.method === 'GET' && url.searchParams.has('prefix')) {
      const prefix = url.searchParams.get('prefix')!, marker = url.searchParams.get('marker') || '';
      const keys = [...files.keys()].filter(key => key.startsWith(prefix) && key > marker && (staleGeneration === undefined || !key.includes('/changes/') || writes.filter(item => item.includes('/changes/')).slice(0, staleGeneration).includes(key))).sort(), selected = keys.slice(0, 2), more = keys.length > 2;
      return new Response(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextMarker>${escapeXml(selected.at(-1)!)}</NextMarker>` : ''}${selected.map(key => `<Contents><Key>${escapeXml(key)}</Key><ETag>${etag}</ETag><Size>${files.get(key)!.length}</Size></Contents>`).join('')}</ListBucketResult>`);
    }
    if (init.method === 'PUT') {
      assert.equal(headers.get('x-cos-forbid-overwrite'), 'true'); assert.equal(headers.has('if-match'), false);
      if (key.includes('/changes/') && beforeCreate) { const callback = beforeCreate; beforeCreate = undefined; await callback(); }
      // Deliberately accept every PUT, including same-key races, as on the reported COS environment.
      files.set(key, new Uint8Array(init.body as ArrayBuffer).slice()); writes.push(key);
      return new Response(null, { status: 200, headers: { etag } });
    }
    if (init.method === 'DELETE') { files.delete(key); return new Response(null, { status: 204 }); }
    return new Response(files.get(key) ?? null, { status: files.has(key) ? 200 : 404, headers: { etag } });
  });
  return { provider, files, writes, staleList(generation: number) { staleGeneration = generation; }, restoreList() { staleGeneration = undefined; }, beforeCreate(callback: () => Promise<void>) { beforeCreate = callback; } };
}
test('COS journal syncs real SQLite drafts, publication, history, groups, unknown data and hard-deletion; repeat publishes no content or changes', async () => {
  const left = await device('cos-left'), right = await device('cos-right'), cloud = cosCloud();
  try {
    const library = await left.repo.putLibrary('腾讯云库'), group = await left.repo.createGroup(library, '目录');
    const id = await left.repo.create('note', library, '已发布', rich('发布正文')); await left.repo.moveDocument(id, library, group); await left.repo.publish(id, 1);
    await left.repo.save(id, 1, '未发布', rich('草稿正文'));
    const future = await left.repo.create('note', library, '未知格式', { type: 'future', schemaVersion: 99, payload: { type: 'future-node', attrs: { preserved: '不丢失' } } });
    await left.run(cloud.provider); await right.run(cloud.provider);
    assert.equal((await right.repo.get(id)).title, '未发布'); assert.equal((await right.repo.get(future)).content.payload.attrs.preserved, '不丢失');
    assert.equal((await right.db.getFirstAsync('SELECT title FROM published_documents WHERE document_id=?', id)).title, '已发布');
    assert.equal((await right.db.getFirstAsync('SELECT parent_id FROM directory_entries WHERE document_id=?', id)).parent_id, group);
    const before = cloud.writes.length; await left.run(cloud.provider); await right.run(cloud.provider); assert.equal(cloud.writes.length, before);
    await left.repo.trashDocument(future); await left.run(cloud.provider); await right.run(cloud.provider); assert.ok((await right.repo.get(future)).deletedAt);
    await left.repo.restoreDocument(future); await left.run(cloud.provider); await right.run(cloud.provider); assert.equal((await right.repo.get(future)).deletedAt, null);
    await left.repo.trashDocument(future); await left.repo.emptyTrash([future], []); await left.run(cloud.provider); await right.run(cloud.provider); assert.equal(await right.repo.get(future), null);
    assert.deepEqual(await right.db.getAllAsync('PRAGMA foreign_key_check'), []);
    assert.ok([...cloud.files.keys()].every(key => key.startsWith('app/cos-v2/')));
    assert.ok([...cloud.files.keys()].filter(key => key.includes('/changes/')).length >= 3);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('COS two SQLite writers independently publish simultaneous edits and converge with a stable conflict copy', async () => {
  const left = await device('cos-race-left'), right = await device('cos-race-right'), cloud = cosCloud();
  try {
    const id = await left.repo.create('note', 'inbox', '原文', rich('原始正文')); await left.run(cloud.provider); await right.run(cloud.provider);
    await left.repo.save(id, (await left.repo.get(id)).revision, '左边修改', rich('左边完整正文'));
    await right.repo.save(id, (await right.repo.get(id)).revision, '右边修改', rich('右边完整正文'));
    cloud.beforeCreate(async () => { await right.run(cloud.provider); });
    const result = await left.run(cloud.provider); assert.equal(result.conflicts, 0);
    await right.run(cloud.provider); await left.run(cloud.provider);
    for (const device of [left, right]) {
      const documents = await device.db.getAllAsync('SELECT id,title,search_text FROM documents');
      assert.equal(documents.length, 2); assert.ok(documents.some((doc: any) => doc.search_text.includes('左边完整正文'))); assert.ok(documents.some((doc: any) => doc.search_text.includes('右边完整正文')));
      assert.equal(documents.filter((doc: any) => doc.id.startsWith('conflict-')).length, 1);
      assert.deepEqual(await device.db.getAllAsync('PRAGMA foreign_key_check'), []);
    }
    const count = cloud.writes.length; await right.run(cloud.provider); assert.equal(cloud.writes.length, count);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});

test('COS immutable attachment upload preserves image references and deduplicates repeated sync', async () => {
  const left = await device('cos-image-left'), right = await device('cos-image-right'), cloud = cosCloud();
  try {
    native.files.set('file:///cos-image.png', new Uint8Array([4, 8, 15, 16, 23, 42]));
    native.Paths.document = 'file:///cos-image-left'; const asset = await new runtime.AssetRepository(left.db).importImage('file:///cos-image.png', 'image/png');
    const id = await left.repo.create('memo', 'inbox', '腾讯云图片', { ...rich('图片正文'), payload: { type: 'doc', content: [{ type: 'image', attrs: { assetId: asset, src: `asset://${asset}` } }] } });
    await left.run(cloud.provider); await right.run(cloud.provider);
    const received = await right.repo.get(id); assert.equal(received.content.payload.content[0].type, 'image');
    const row = await right.db.getFirstAsync('SELECT * FROM assets WHERE id=?', received.content.payload.content[0].attrs.assetId); assert.ok(row);
    assert.deepEqual([...native.files.get(`file:///cos-image-right/assets/${row.hash}`)!], [4, 8, 15, 16, 23, 42]);
    const count = cloud.writes.length; await right.run(cloud.provider); assert.equal(cloud.writes.length, count);
    assert.equal(cloud.writes.filter(key => key.includes('/assets/')).length, 1);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('COS index published before a failed local apply can be retried without losing data or duplicating content', async () => {
  const local = await device('cos-retry'), cloud = cosCloud();
  try {
    const id = await local.repo.create('note', 'inbox', '重试', rich('保留正文'));
    const apply = local.store.apply.bind(local.store); let fail = true;
    local.store.apply = async (...args: any[]) => { if (fail) throw new Error('simulated local commit failure'); return apply(...args); };
    await assert.rejects(local.run(cloud.provider), /local commit failure/); assert.deepEqual(await local.store.base(), {}); assert.equal((await local.repo.get(id)).title, '重试');
    const before = cloud.writes.length; fail = false; await local.run(cloud.provider);
    assert.equal(cloud.writes.length, before); assert.ok((await local.store.base())[`document/${id}`]);
    assert.equal((await local.db.getAllAsync('SELECT * FROM documents')).length, 1);
  } finally { await local.db.closeAsync(); }
});
test('S3 vendor selection keeps legacy credentials valid and binds COS credentials/baseline to a distinct target', async () => {
  const local = await device('cos-credentials');
  try {
    const config = { endpoint: 'https://cos.ap-guangzhou.myqcloud.com', region: 'ap-guangzhou', bucket: 'test-1250000000', prefix: 'app', pathStyle: false, allowHttp: false };
    const secrets = { accessKey: 'example-id', secretKey: 'example-secret' };
    const generic = await runtime.saveConfiguration(local.repo, { kind: 's3', config, autoSync: false, target: '' }, secrets);
    const loaded = await runtime.loadConfiguration(local.repo, 's3'); assert.equal(loaded.configuration.config.vendor, undefined); assert.equal(loaded.credentials.secretKey, secrets.secretKey);
    await local.repo.setPreference(`syncBase:${generic.target}`, { 'document/old': 'a'.repeat(64) });
    const cos = await runtime.saveConfiguration(local.repo, { kind: 's3', config: { ...config, vendor: 'tencent' }, autoSync: false, target: '' }, secrets);
    assert.notEqual(cos.target, generic.target); assert.equal((await runtime.loadConfiguration(local.repo, 's3')).credentials.secretKey, secrets.secretKey);
    assert.deepEqual(await new runtime.SQLiteSyncStore(local.repo, cos.target).base(), {});
    assert.ok((await local.repo.preference(`syncBase:${generic.target}`, {}))['document/old']);
    await local.repo.setPreference('syncConfiguration:s3', { ...cos, config: { ...cos.config, vendor: 'generic' } });
    assert.equal((await runtime.loadConfiguration(local.repo, 's3')).credentials, null);
  } finally { await local.db.closeAsync(); }
});

test('COS stale listings cannot roll a device back: known causal records are persisted atomically with content', async () => {
  const local = await device('cos-stale'), cloud = cosCloud();
  try {
    const id = await local.repo.create('note', 'inbox', '第一代', rich('第一代正文')); await local.run(cloud.provider);
    await local.repo.save(id, (await local.repo.get(id)).revision, '第二代', rich('最新正文')); await local.run(cloud.provider);
    cloud.staleList(1);
    await local.run(cloud.provider);
    assert.equal((await local.repo.get(id)).title, '第二代');
    assert.equal((await local.db.getAllAsync('SELECT * FROM documents')).length, 1);
    assert.equal([...cloud.files.keys()].filter(key => key.includes('/changes/')).length, 2);
  } finally { await local.db.closeAsync(); }
});

test('COS v2 three devices converge on simultaneous independent changes with one stable conflict copy and no repeated commits', async () => {
  const left = await device('cos-3-left'), right = await device('cos-3-right'), third = await device('cos-3-third'), cloud = cosCloud();
  try {
    const id = await left.repo.create('note', 'inbox', '共同版本', rich('共同正文')); await left.run(cloud.provider); await right.run(cloud.provider);
    await left.repo.save(id, (await left.repo.get(id)).revision, '设备A', rich('A的独立正文'));
    await right.repo.save(id, (await right.repo.get(id)).revision, '设备B', rich('B的独立正文'));
    cloud.beforeCreate(async () => { await right.run(cloud.provider); }); await left.run(cloud.provider);
    const branches = [...cloud.files].filter(([key]) => key.includes('/changes/')).map(([, bytes]) => JSON.parse(new TextDecoder().decode(bytes)));
    assert.equal(branches.length, 3); assert.deepEqual(branches[1].parents, branches[2].parents);
    const result = await third.run(cloud.provider); assert.equal(result.conflicts, 1);
    await left.run(cloud.provider); await right.run(cloud.provider); await third.run(cloud.provider);
    const rows = await third.db.getAllAsync('SELECT id,title,search_text FROM documents ORDER BY id');
    assert.equal(rows.length, 2); assert.ok(rows.some((row: any) => row.search_text.includes('a的独立正文'))); assert.ok(rows.some((row: any) => row.search_text.includes('b的独立正文')));
    for (const client of [left, right]) assert.deepEqual(await client.db.getAllAsync('SELECT id,title,search_text FROM documents ORDER BY id'), rows);
    const count = cloud.writes.length; await third.run(cloud.provider); await left.run(cloud.provider); assert.equal(cloud.writes.length, count);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); await third.db.closeAsync(); }
});
test('COS v2 concurrent hard deletion versus edit keeps the edited content and converges without resurrection loops', async () => {
  const left = await device('cos-delete-left'), right = await device('cos-delete-right'), cloud = cosCloud();
  try {
    const id = await left.repo.create('note', 'inbox', '原始版本', rich('原文')); await left.run(cloud.provider); await right.run(cloud.provider);
    await left.repo.trashDocument(id); await left.repo.emptyTrash([id], []);
    await right.repo.save(id, (await right.repo.get(id)).revision, '离线编辑', rich('删除期间保留的修改'));
    cloud.beforeCreate(async () => { await right.run(cloud.provider); }); await left.run(cloud.provider);
    await right.run(cloud.provider); await left.run(cloud.provider);
    assert.equal((await left.repo.get(id)).title, '离线编辑'); assert.equal((await right.repo.get(id)).title, '离线编辑');
    const count = cloud.writes.length; await right.run(cloud.provider); assert.equal(cloud.writes.length, count);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('COS v2 a later causal edit supersedes its ancestor and is not misclassified as a conflict', async () => {
  const left = await device('cos-causal-left'), right = await device('cos-causal-right'), fresh = await device('cos-causal-fresh'), cloud = cosCloud();
  try {
    const id = await left.repo.create('note', 'inbox', '第一版', rich('第一版正文')); await left.run(cloud.provider); await right.run(cloud.provider);
    await right.repo.save(id, (await right.repo.get(id)).revision, '第二版', rich('第二版正文')); await right.run(cloud.provider);
    const result = await fresh.run(cloud.provider); assert.equal(result.conflicts, 0);
    assert.equal((await fresh.repo.get(id)).title, '第二版'); assert.equal((await fresh.db.getAllAsync('SELECT * FROM documents')).length, 1);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); await fresh.db.closeAsync(); }
});
test('COS v2 fetches causal parents omitted from a partial list and retains cached records if the list later omits everything', async () => {
  const left = await device('cos-parent-left'), right = await device('cos-parent-right'), cloud = cosCloud();
  try {
    const id = await left.repo.create('note', 'inbox', '第一版', rich('正文')); await left.run(cloud.provider);
    await left.repo.save(id, (await left.repo.get(id)).revision, '第二版', rich('更新正文')); await left.run(cloud.provider);
    const originalList = cloud.provider.list.bind(cloud.provider);
    const changes = [...cloud.files.keys()].filter(key => key.includes('/changes/'));
    cloud.provider.list = async () => ({ objects: [{ key: changes.at(-1)!.slice('app/cos-v2/'.length), size: 1, etag: '"etag"' }] });
    await right.run(cloud.provider); assert.equal((await right.repo.get(id)).title, '第二版');
    cloud.provider.list = originalList; cloud.staleList(0);
    await right.run(cloud.provider); assert.equal((await right.repo.get(id)).title, '第二版');
    assert.equal(Object.keys((await right.store.journalState()).records).length, 2);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('COS v2 corrupted changes cannot advance local causal metadata or replace content', async () => {
  const left = await device('cos-corrupt-left'), right = await device('cos-corrupt-right'), cloud = cosCloud();
  try {
    const id = await left.repo.create('note', 'inbox', '完整原文', rich('正文')); await left.run(cloud.provider);
    const record = [...cloud.files.keys()].find(key => key.includes('/changes/'))!; cloud.files.set(record, new TextEncoder().encode('{"corrupted":true}'));
    await assert.rejects(right.run(cloud.provider), /变更记录哈希校验失败/);
    assert.equal(await right.repo.get(id), null); assert.equal(await right.store.journalState(), null); assert.deepEqual(await right.store.base(), {});
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});

for (const mode of ['generic', 'cos'] as const) test(`${mode}: cloud latest state tracks edits, note/memo trash, restoration and permanent deletion on existing and fresh devices`, async () => {
  const left = await device(`${mode}-lifecycle-left`), right = await device(`${mode}-lifecycle-right`), fresh = await device(`${mode}-lifecycle-fresh`);
  const cloud = mode === 'cos' ? cosCloud() : new Cloud(), provider = mode === 'cos' ? (cloud as ReturnType<typeof cosCloud>).provider : cloud;
  const remoteValue = async (key: string) => {
    let hash: string | null | undefined;
    if (mode === 'generic') hash = JSON.parse(new TextDecoder().decode((await (cloud as Cloud).read('manifest.json')).bytes)).entries[key];
    else for (const [name, bytes] of (cloud as ReturnType<typeof cosCloud>).files) if (name.includes('/changes/')) {
      const record = JSON.parse(new TextDecoder().decode(bytes)); if (Object.hasOwn(record.changes, key)) hash = record.changes[key];
    }
    return typeof hash === 'string' ? JSON.parse(new TextDecoder().decode((await provider.read(`objects/${hash}.json`)).bytes)) : hash;
  };
  try {
    const note = await left.repo.create('note', 'inbox', '原笔记', rich('原始笔记正文')), memo = await left.repo.create('memo', 'inbox', '原小记', rich('原始小记正文'));
    await left.repo.publish(note, 1); await left.run(provider); await right.run(provider);
    await left.repo.save(note, (await left.repo.get(note)).revision, '修改后笔记', rich('修改后笔记正文'));
    await left.repo.save(memo, (await left.repo.get(memo)).revision, '修改后小记', rich('修改后小记正文'));
    await left.repo.metadata(memo, { pinned: true, tags: ['已修改'] }); await left.run(provider); await right.run(provider);
    const noteCloud = await remoteValue(`document/${note}`), memoCloud = await remoteValue(`document/${memo}`);
    assert.equal(noteCloud.document.title, '修改后笔记'); assert.ok(noteCloud.content.envelope.includes('修改后笔记正文')); assert.equal(noteCloud.published.title, '原笔记');
    assert.equal(memoCloud.document.title, '修改后小记'); assert.ok(memoCloud.content.envelope.includes('修改后小记正文')); assert.equal(memoCloud.document.pinned, 1);
    for (const id of [note, memo]) await left.repo.trashDocument(id);
    await left.run(provider); await right.run(provider); await fresh.run(provider);
    for (const id of [note, memo]) {
      const cloudDocument = await remoteValue(`document/${id}`); assert.ok(cloudDocument.document.deleted_at); assert.ok(cloudDocument.document.delete_batch_id); assert.ok(cloudDocument.content.envelope.includes('修改后'));
      for (const client of [right, fresh]) { assert.ok((await client.repo.get(id)).deletedAt); assert.ok(await client.db.getFirstAsync('SELECT * FROM document_contents WHERE document_id=?', id)); }
    }
    assert.equal((await fresh.db.getFirstAsync('SELECT count(*) AS n FROM documents WHERE deleted_at IS NULL')).n, 0);
    for (const id of [note, memo]) await right.repo.restoreDocument(id);
    await right.run(provider); await left.run(provider); await fresh.run(provider);
    for (const id of [note, memo]) { assert.equal((await remoteValue(`document/${id}`)).document.deleted_at, null); assert.equal((await left.repo.get(id)).deletedAt, null); assert.equal((await fresh.repo.get(id)).deletedAt, null); }
    for (const id of [note, memo]) await left.repo.trashDocument(id);
    await left.repo.emptyTrash([note, memo], []); await left.run(provider); await right.run(provider); await fresh.run(provider);
    for (const id of [note, memo]) { assert.equal(await remoteValue(`document/${id}`), null); assert.equal(await right.repo.get(id), null); assert.equal(await fresh.repo.get(id), null); }
    await right.run(provider); await left.run(provider); assert.equal((await left.db.getAllAsync('SELECT * FROM documents')).length, 0);
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); await fresh.db.closeAsync(); }
});
for (const mode of ['generic', 'cos'] as const) test(`${mode}: synced library trash/restore preserves previous independent trash and permanent library deletion propagates`, async () => {
  const left = await device(`${mode}-library-left`), right = await device(`${mode}-library-right`), fresh = await device(`${mode}-library-fresh`);
  const cloud = mode === 'cos' ? cosCloud() : new Cloud(), provider = mode === 'cos' ? (cloud as ReturnType<typeof cosCloud>).provider : cloud;
  try {
    const library = await left.repo.putLibrary('整库回收站'), prior = await left.repo.create('note', library, '之前已删除', rich('原有回收站正文'));
    const note = await left.repo.create('note', library, '随库删除笔记', rich('笔记正文')), memo = await left.repo.create('memo', library, '独立小记', rich('小记正文'));
    await left.repo.trashDocument(prior); await left.run(provider); await right.run(provider);
    const priorBatch = (await right.db.getFirstAsync('SELECT delete_batch_id FROM documents WHERE id=?', prior)).delete_batch_id;
    await left.repo.trashLibrary(library); await left.run(provider); await right.run(provider); await fresh.run(provider);
    for (const client of [right, fresh]) {
      assert.ok((await client.db.getFirstAsync('SELECT deleted_at FROM knowledge_bases WHERE id=?', library)).deleted_at);
      for (const id of [prior, note]) assert.ok((await client.repo.get(id)).deletedAt);
      assert.equal((await client.repo.get(memo)).deletedAt, null);
      assert.equal((await client.repo.get(memo)).knowledgeBaseId, null);
    }
    await right.repo.restoreLibrary(library); await right.run(provider); await left.run(provider); await fresh.run(provider);
    for (const client of [left, fresh]) {
      assert.equal((await client.db.getFirstAsync('SELECT deleted_at FROM knowledge_bases WHERE id=?', library)).deleted_at, null);
      assert.ok((await client.repo.get(prior)).deletedAt); assert.equal((await client.db.getFirstAsync('SELECT delete_batch_id FROM documents WHERE id=?', prior)).delete_batch_id, priorBatch);
      for (const id of [note, memo]) assert.equal((await client.repo.get(id)).deletedAt, null);
    }
    await left.repo.trashLibrary(library); await left.repo.emptyTrash([], [library]); await left.run(provider); await right.run(provider); await fresh.run(provider);
    for (const client of [right, fresh]) {
      assert.equal(await client.db.getFirstAsync('SELECT * FROM knowledge_bases WHERE id=?', library), null);
      for (const id of [prior, note]) assert.equal(await client.repo.get(id), null);
      assert.equal((await client.repo.get(memo)).title, '独立小记');
      assert.equal((await client.repo.get(memo)).knowledgeBaseId, null);
      assert.equal(await client.db.getFirstAsync('SELECT id FROM directory_entries WHERE document_id=?', memo), null);
      assert.deepEqual(await client.db.getAllAsync('PRAGMA foreign_key_check'), []);
    }
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); await fresh.db.closeAsync(); }
});

for (const mode of ['generic', 'cos'] as const) test(`${mode}: memo tag add/remove persists, updates real suggestions/filter counts and propagates to another device`, async () => {
  const left = await device(`${mode}-tags-left`), right = await device(`${mode}-tags-right`), cloud = mode === 'cos' ? cosCloud() : new Cloud(), provider = mode === 'cos' ? (cloud as ReturnType<typeof cosCloud>).provider : cloud;
  try {
    const id = await left.repo.create('memo', 'inbox', '带标签的小记', rich('正文不变'));
    await left.repo.metadata(id, { tags: ['设计', '阅读', '设计'] });
    assert.deepEqual((await left.repo.memoTags()).map((item: any) => [item.tag, item.count]).sort(), [['设计', 1], ['阅读', 1]].sort());
    assert.deepEqual((await left.repo.page({ presentation: 'memo', tags: ['阅读'] })).items.map((item: any) => item.id), [id]);
    await left.run(provider); await right.run(provider); assert.deepEqual((await right.repo.get(id)).tags, ['设计', '阅读']);
    await left.repo.metadata(id, { tags: ['产品'] }); await left.run(provider); await right.run(provider);
    assert.deepEqual((await right.repo.get(id)).tags, ['产品']); assert.equal((await right.repo.page({ presentation: 'memo', tags: ['阅读'] })).items.length, 0);
    assert.deepEqual((await right.repo.memoTags()).map((item: any) => item.tag), ['产品']);
    await left.repo.metadata(id, { tags: [] }); await left.run(provider); await right.run(provider);
    assert.deepEqual((await right.repo.get(id)).tags, []); assert.deepEqual(await right.repo.memoTags(), []);
    assert.equal((await right.repo.get(id)).content.payload.content[0].content[0].text, '正文不变');
  } finally { await left.db.closeAsync(); await right.db.closeAsync(); }
});
test('pull sync is service-owned, coalesces screens, completes after the initiating subscription leaves', async () => {
  const left = await device('pull-sync'), files = new Map<string, Buffer>();
  let release!: () => void, arrived!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }), first = new Promise<void>(resolve => { arrived = resolve; });
  let held = false;
  const etag = (body: Buffer) => `"${createHash('sha256').update(body).digest('hex')}"`;
  const server = createServer(async (request, response) => {
    if (!held) { held = true; arrived(); await gate; }
    const path = request.url!, body: Buffer[] = [];for await (const chunk of request) body.push(chunk);
    const old = files.get(path);
    if (request.method === 'MKCOL') { response.writeHead(201).end(); return; }
    if (request.method === 'PUT') {
      if ((request.headers['if-none-match'] === '*' && old) || (request.headers['if-match'] && (!old || request.headers['if-match'] !== etag(old)))) { response.writeHead(412).end(); return; }
      const next = Buffer.concat(body); files.set(path, next); response.writeHead(201, {etag:etag(next)}).end(); return;
    }
    if (request.method === 'GET') { if(!old) response.writeHead(404).end(); else response.writeHead(200,{etag:etag(old)}).end(old); return; }
    if (request.method === 'DELETE') { files.delete(path);response.writeHead(204).end();return; }
    response.writeHead(207,{'content-type':'application/xml'}).end('<d:multistatus xmlns:d="DAV:"></d:multistatus>');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as {port:number};
    await runtime.saveConfiguration(left.repo, {kind:'webdav',config:{url:`http://127.0.0.1:${address.port}/dav/`,prefix:'notes',allowHttp:true},autoSync:false,target:''},{username:'test',password:'test'});
    await left.repo.create('note','inbox','后台同步',rich('真实正文'));
    const unsubscribe = runtime.useSyncRuntime.subscribe(() => {});
    const a = runtime.syncSelected(left.repo, '/');
    await first;
    assert.equal(runtime.useSyncRuntime.getState().running,true);assert.equal(runtime.useSyncRuntime.getState().originPath,'/');
    const b = runtime.syncSelected(left.repo,'/memos');assert.equal(a,b);
    unsubscribe();release();
    const result=await a;assert.ok(result.uploaded>0);assert.equal(runtime.useSyncRuntime.getState().running,false);assert.equal(runtime.useSyncRuntime.getState().outcome.failed,false);assert.match(runtime.useSyncRuntime.getState().outcome.message,/同步完成/);
    assert.ok([...files.keys()].some(path=>path.endsWith('manifest.json')));
    assert.equal((await left.repo.list()).some((doc:any)=>doc.title==='后台同步'),true);
  } finally {release();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await left.db.closeAsync();}
});
test('pull sync checks configuration and credentials even while editing before any network run',async()=>{
  const left=await device('pull-no-config');
  try{
    await assert.rejects(runtime.syncSelected(left.repo,'/memos'),/配置云端服务/);assert.match(runtime.useSyncRuntime.getState().outcome.message,/本地内容已刷新/);assert.equal(runtime.useSyncRuntime.getState().running,false);
    const finish=runtime.beginEditing();
    try {
      await left.repo.setPreference('selectedSync','s3');
      await assert.rejects(runtime.syncSelected(left.repo,'/'),/配置|凭据/);
      assert.match(runtime.useSyncRuntime.getState().outcome.message,/配置|凭据/);
      assert.equal(runtime.useSyncRuntime.getState().running,false);
    } finally {finish();}
  }finally{await left.db.closeAsync();}
});
test('pull sync credential failure releases lock and publishes a retryable global error',async()=>{
  const left=await device('pull-credentials');
  try{
    await runtime.saveConfiguration(left.repo,{kind:'webdav',config:{url:'https://example.invalid/dav/',prefix:'notes',allowHttp:false},autoSync:false,target:''},{username:'test',password:'test'});native.secureItems.clear();
    await assert.rejects(runtime.syncSelected(left.repo,'/'),/凭据/);const first=runtime.useSyncRuntime.getState().outcome;assert.equal(first.failed,true);assert.equal(runtime.useSyncRuntime.getState().running,false);
    await assert.rejects(runtime.syncSelected(left.repo,'/memos'),/凭据/);assert.ok(runtime.useSyncRuntime.getState().outcome.id>first.id);
  }finally{await left.db.closeAsync();}
});
