import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
let runtime: any, temporary: string;
before(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'shiye-repo-'));
  const result = await build({ stdin: { contents: `export { DocumentRepository } from './src/storage/DocumentRepository'; export { initializeDatabase } from './src/storage/database'; export { readBackupSnapshot, replaceBackupSnapshot, prepareSerializedDatabase } from './src/storage/BackupSnapshot';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: true, outfile: join(temporary, 'repository.mjs'), plugins: [{ name: 'expo-uuid-for-node', setup(builder) { builder.onResolve({ filter: /^expo-crypto$/ }, () => ({ path: 'uuid', namespace: 'node-uuid' })); builder.onLoad({ filter: /.*/, namespace: 'node-uuid' }, () => ({ contents: "export { randomUUID } from 'node:crypto';" })); } }] });
  runtime = await import(pathToFileURL(join(temporary, 'repository.mjs')).href);
});
after(async () => { if (temporary) await rm(temporary, { recursive: true, force: true }); });
class SQLite {
  raw = new DatabaseSync(':memory:');
  async execAsync(sql: string) { this.raw.exec(sql); }
  async runAsync(sql: string, ...args: any[]) { return this.raw.prepare(sql).run(...args); }
  async getFirstAsync(sql: string, ...args: any[]) { return this.raw.prepare(sql).get(...args) ?? null; }
  async getAllAsync(sql: string, ...args: any[]) { return this.raw.prepare(sql).all(...args); }
  async withExclusiveTransactionAsync(action: (tx: SQLite) => Promise<void>) { this.raw.exec('BEGIN IMMEDIATE'); try { await action(this); this.raw.exec('COMMIT'); } catch (e) { this.raw.exec('ROLLBACK'); throw e; } }
}
const content = (text: string) => ({ type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } });
async function fixture() { const db = new SQLite(); await runtime.initializeDatabase(db); return { db, repo: new runtime.DocumentRepository(db) }; }
test('publishing is explicit: later autosave keeps the published reading version intact', async () => {
  const { db, repo } = await fixture();
  try {
    const id = await repo.create('note', 'inbox', '第一版', content('已发布'));
    assert.equal(await repo.published(id), null);
    await repo.publish(id, 1);
    await repo.save(id, 1, '第二版草稿', content('未发布'));
    assert.equal((await repo.get(id)).title, '第二版草稿');
    assert.equal((await repo.published(id)).title, '第一版');
    await assert.rejects(repo.publish(id, 1), /已变化/);
    await repo.publish(id, 2);
    assert.equal((await repo.published(id)).title, '第二版草稿');
    await assert.rejects(repo.save(id, 1, '过期写入', content('旧')), /已发生变化/);
    assert.equal((await repo.get(id)).revision, 2);
  } finally { db.raw.close(); }
});
test('v2 upgrade seeds reading snapshots without losing documents or drafts', async () => {
  const { db, repo } = await fixture();
  try {
    const id = await repo.create('note', 'inbox', '旧版本笔记', content('原文'));
    db.raw.exec('DROP TABLE published_documents; PRAGMA user_version=2;');
    await runtime.initializeDatabase(db);
    assert.equal((await repo.published(id)).title, '旧版本笔记');
    assert.equal((await repo.get(id)).revision, 1);
    await runtime.initializeDatabase(db);
    assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, 4);
  } finally { db.raw.close(); }
});
test('hidden data is retained, new content survives and restoring display merges both', async () => {
  const { db, repo } = await fixture();
  try {
    const old = await repo.create('memo', 'inbox', '旧小记', content('旧'));
    await repo.hideExistingData(true);
    assert.equal((await repo.list()).length, 0);
    assert.equal((await repo.libraries()).length, 0);
    const library = await repo.putLibrary('隐藏期间新建');
    const fresh = await repo.create('note', library, '新笔记', content('新'));
    assert.deepEqual((await repo.list()).map((d: any) => d.id), [fresh]);
    await repo.hideExistingData(false);
    assert.deepEqual(new Set((await repo.list()).map((d: any) => d.id)), new Set([old, fresh]));
  } finally { db.raw.close(); }
});
test('trash restore preserves IDs, content, pin state, published version and tags', async () => {
  const { db, repo } = await fixture();
  try {
    const id = await repo.create('memo', 'inbox', '小记', content('正文'));
    await repo.metadata(id, { pinned: true, tags: ['标签'] });
    await repo.publish(id, 1);
    await assert.rejects(repo.permanentlyDelete(id), /只能永久删除/);
    await repo.trashDocument(id);
    assert.equal((await repo.list()).length, 0);
    await repo.restoreDocument(id);
    const document = await repo.get(id);
    assert.equal(document.id, id); assert.equal(document.pinned, true); assert.deepEqual(document.tags, ['标签']);
    assert.equal((await repo.published(id)).revision, 1);
    await repo.trashDocument(id); await repo.permanentlyDelete(id);
    assert.equal(await repo.get(id), null); assert.equal(await repo.published(id), null);
  } finally { db.raw.close(); }
});
test('nested nodes validate their library and permit deeper levels', async () => {
  const { db, repo } = await fixture();
  try {
    const root = await repo.createGroup('inbox', '一级'), nested = await repo.createGroup('inbox', '二级', root);
    await repo.createGroup('inbox', '三级', nested);
    const other = await repo.putLibrary('其他');
    await assert.rejects(repo.createGroup(other, '无效节点', root), /父节点不存在/);
    assert.equal((await repo.directory('inbox')).length, 3);
  } finally { db.raw.close(); }
});

test('full backup restoration replaces rows atomically and retains published/draft versions', async () => {
  const original = await fixture(), destination = await fixture();
  try {
    const id = await original.repo.create('note', 'inbox', '发布', content('发布'));
    await original.repo.publish(id, 1); await original.repo.save(id, 1, '草稿', content('草稿'));
    await destination.repo.create('memo', 'inbox', '旧内容', content('旧内容'));
    const snapshot = await runtime.readBackupSnapshot(original.db, destination.db);
    await destination.db.withExclusiveTransactionAsync(tx => runtime.replaceBackupSnapshot(tx, snapshot));
    assert.equal((await destination.repo.list()).length, 1);
    assert.equal((await destination.repo.get(id)).title, '草稿');
    assert.equal((await destination.repo.published(id)).title, '发布');
    const broken = snapshot.map((table: any) => table.table === 'documents' ? { ...table, rows: table.rows.map((row: any) => ({ ...row, knowledge_base_id: 'missing' })) } : table);
    await assert.rejects(destination.db.withExclusiveTransactionAsync(tx => runtime.replaceBackupSnapshot(tx, broken)), /无效数据关联/);
    assert.equal((await destination.repo.get(id)).knowledgeBaseId, 'inbox');
  } finally { original.db.raw.close(); destination.db.raw.close(); }
});

test('empty trash deletes nested library entries and rolls back if an active item is included', async () => {
  const { db, repo } = await fixture();
  try {
    const library = await repo.putLibrary('待删除'), group = await repo.createGroup(library, '父节点');
    const child = await repo.createGroup(library, '子节点', group);
    const id = await repo.create('note', library, '待删除笔记', content('正文'));
    await repo.moveDocument(id, library, child);
    await repo.publish(id, 1); await repo.trashLibrary(library);
    const active = await repo.create('memo', 'inbox', '保留', content('保留'));
    await assert.rejects(repo.emptyTrash([active], [library]), /只能永久删除/);
    assert.notEqual(await repo.get(id), null);
    await repo.emptyTrash([id], [library]);
    assert.equal(await repo.get(id), null);
    assert.notEqual(await repo.get(active), null);
    assert.equal((await repo.libraries(true)).length, 0);
    assert.deepEqual(await db.getAllAsync('PRAGMA foreign_key_check'), []);
  } finally { db.raw.close(); }
});

test('serialized WAL header is normalized on a copy before restore', () => {
  const bytes = new Uint8Array(128); [...'SQLite format 3\0'].forEach((char, i) => { bytes[i] = char.charCodeAt(0); }); bytes[18] = 2; bytes[19] = 2;
  const copy = runtime.prepareSerializedDatabase(bytes);
  assert.equal(copy[18], 1); assert.equal(copy[19], 1); assert.equal(bytes[18], 2);
  assert.throws(() => runtime.prepareSerializedDatabase(new Uint8Array(128)), /数据库格式无效/);
});

test('reading position and editing selection are stored separately and purged together', async () => {
  const { db, repo } = await fixture();
  try {
    const id = await repo.create('note', 'inbox', '位置', content('正文'));
    await repo.saveViewState(id, { scrollTop: 120 });
    await repo.saveViewState(id, { scrollTop: 20, from: 3, to: 5 }, 'editor');
    assert.deepEqual(await repo.viewState(id), { scrollTop: 120 });
    assert.deepEqual(await repo.viewState(id, 'editor'), { scrollTop: 20, from: 3, to: 5 });
    await repo.trashDocument(id); await repo.permanentlyDelete(id);
    assert.deepEqual(await repo.viewState(id), {}); assert.deepEqual(await repo.viewState(id, 'editor'), {});
  } finally { db.raw.close(); }
});

test('list filters hidden documents and exact tags before applying its limit', async () => {
  const { db, repo } = await fixture();
  try {
    const old = await repo.create('memo', 'inbox', '可见旧记录', content('正文'));
    const tagged = await repo.create('memo', 'inbox', '标签记录', content('正文'));
    const hidden = await repo.create('memo', 'inbox', '隐藏新记录', content('正文'));
    await repo.metadata(tagged, { tags: ['精确', '引号"与百分号%'] });
    await repo.metadata(old, { tags: ['精确的前缀'] });
    // Ensure ordering does not depend on whether creates occurred in the same millisecond.
    await db.runAsync('UPDATE documents SET updated_at=? WHERE id=?', 1, old);
    await db.runAsync('UPDATE documents SET updated_at=? WHERE id=?', 2, tagged);
    await db.runAsync('UPDATE documents SET updated_at=? WHERE id=?', 3, hidden);
    await repo.setPreference('hiddenData', { documents: [hidden], libraries: [] });
    assert.deepEqual((await repo.list({ limit: 1 })).map((d: any) => d.id), [tagged]);
    assert.deepEqual((await repo.list({ tag: '精确', limit: 1 })).map((d: any) => d.id), [tagged]);
    assert.deepEqual((await repo.list({ tag: '引号"与百分号%', limit: 1 })).map((d: any) => d.id), [tagged]);
    assert.equal((await repo.list({ tag: '确', limit: 1 })).length, 0);
    assert.equal((await repo.list({ limit: 0 })).length, 0);
  } finally { db.raw.close(); }
});

test('keyset pages handle pinned/timestamp ties and survive deletion of the cursor row', async () => {
  const { db, repo } = await fixture();
  try {
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) ids.push(await repo.create('memo', 'inbox', `小记 ${i}`, content('正文')));
    await db.execAsync('UPDATE documents SET created_at=100,updated_at=100');
    await repo.metadata(ids[0], { pinned: true, tags: ['甲', '乙'] });
    await repo.metadata(ids[1], { pinned: true, tags: ['乙'] });
    await repo.metadata(ids[2], { tags: ['甲'] });
    const expected = (await repo.list({ order: 'created' })).map((doc: any) => doc.id);
    const first = await repo.page({ order: 'created' }, undefined, 2);
    assert.deepEqual(first.items.map((doc: any) => doc.id), expected.slice(0, 2));
    await repo.trashDocument(first.items.at(-1).id);
    // A new record before the cursor must not shift the next page's boundary.
    const fresh = await repo.create('memo', 'inbox', '新小记', content('新'));
    await repo.metadata(fresh, { pinned: true });
    const rest: string[] = []; let cursor = first.nextCursor;
    while (cursor) { const page = await repo.page({ order: 'created' }, cursor, 2); rest.push(...page.items.map((doc: any) => doc.id)); cursor = page.nextCursor; }
    assert.deepEqual(rest, expected.slice(2));
    await assert.rejects(repo.page({ order: 'recent' }, first.nextCursor, 2), /分页位置无效/);
    await assert.rejects(repo.page({}, undefined, 0), /分页大小无效/);
    assert.equal((await repo.count({ tags: ['甲', '乙'] })), 2); // deleted pinned row had 乙
    assert.deepEqual(new Set(await repo.ids({ tags: ['甲'] })), new Set([ids[0], ids[2]].filter(id => id !== first.items.at(-1).id)));
  } finally { db.raw.close(); }
});

test('unlimited lists, summaries and iteration retain records beyond the former 10000 cap', async () => {
  const { db, repo } = await fixture();
  try {
    const insert = db.raw.prepare("INSERT INTO documents(id,knowledge_base_id,title,type,presentation,revision,created_at,updated_at,search_text,tags) VALUES(?,NULL,?,'richtext','memo',1,1,1,?,'[\"标签\",\"标签\"]')");
    const contents = db.raw.prepare('INSERT INTO document_contents VALUES(?,1,1,?)');
    db.raw.exec('BEGIN');
    for (let i = 0; i < 10003; i++) { const id = `many-${i}`; insert.run(id, id, id); contents.run(id, JSON.stringify(content('正文'))); }
    db.raw.exec('COMMIT');
    assert.equal((await repo.list()).length, 10003);
    const summary = await repo.summaries(); assert.equal(summary.length, 10003); assert.equal('content' in summary[0], false);
    let count = 0; const ids = new Set<string>();
    for await (const doc of repo.iterate()) { count++; ids.add(doc.id); }
    assert.equal(count, 10003); assert.equal(ids.size, count);
    assert.equal((await repo.memoTags())[0].count, 10003);
    await repo.setPreference('hiddenData', { documents: ['many-0'], libraries: [] });
    assert.equal(await repo.count(), 10002);
    assert.equal((await repo.memoTags())[0].count, 10002);
  } finally { db.raw.close(); }
});

test('recent browsing mixes real library and document visits, excludes hidden/deleted items and clears only visible history', async () => {
  const { db, repo } = await fixture();
  try {
    const library = await repo.putLibrary('产品思考');
    const first = await repo.create('note', library, '一篇笔记', content('内容'));
    const second = await repo.create('memo', 'inbox', '小记', content('片段'));
    await repo.recordView(first); await repo.recordView(second); await repo.recordLibraryView(library);
    await db.runAsync('UPDATE recent_views SET viewed_at=? WHERE document_id=?', 100, first);
    await db.runAsync('UPDATE recent_views SET viewed_at=? WHERE document_id=?', 300, second);
    await repo.setPreference('recentLibraryViews', { [library]: 200 });
    let recent = await repo.recentBrowsing();
    assert.deepEqual(recent.map((r: any) => [r.id, r.kind, r.viewedAt]), [[second, 'document', 300], [library, 'library', 200], [first, 'document', 100]]);
    assert.equal(recent[1].count, 1); assert.equal(recent[2].library, '产品思考');
    await repo.recordView(first);
    recent = await repo.recentBrowsing();
    assert.equal(recent[0].id, first); assert.equal(recent.filter((r: any) => r.id === first).length, 1);
    await repo.hideExistingData(true);
    assert.deepEqual(await repo.recentBrowsing(), []);
    const newLibrary = await repo.putLibrary('新知识库');
    const visible = await repo.create('note', newLibrary, '新记录', content('新增'));
    await repo.recordView(visible); await repo.recordLibraryView(newLibrary);
    assert.deepEqual(new Set((await repo.recentBrowsing()).map((r: any) => r.id)), new Set([visible, newLibrary]));
    await repo.clearRecentBrowsing(); assert.deepEqual(await repo.recentBrowsing(), []);
    await repo.hideExistingData(false);
    assert.equal((await repo.recentBrowsing()).length, 3);
    await repo.trashDocument(first);
    assert.ok(!(await repo.recentBrowsing()).some((r: any) => r.id === first));
    await repo.clearRecentBrowsing(); assert.deepEqual(await repo.recentBrowsing(), []);
    assert.equal(await repo.count(), 2); // Clearing visits never deletes content.
  } finally { db.raw.close(); }
});

test('opening a library records visits with one atomic statement and waits out another connection’s short write lock', async () => {
  const db = new SQLite(); db.raw.close();
  const path = join(temporary, 'visit-lock.db'); db.raw = new DatabaseSync(path);
  await runtime.initializeDatabase(db);
  const repo = new runtime.DocumentRepository(db), other = new DatabaseSync(path);
  let release: ReturnType<typeof setTimeout> | undefined;
  try {
    const library = await repo.putLibrary('目录');
    // Browsing must not open a second exclusive transaction while the page is reading.
    db.withExclusiveTransactionAsync = async () => { throw new Error('unexpected exclusive browsing transaction'); };
    other.exec('BEGIN IMMEDIATE');
    release = setTimeout(() => other.exec('COMMIT'), 60);
    await Promise.all([repo.recordLibraryView(library), repo.libraries(), repo.directory(library)]);
    assert.equal((await repo.recentBrowsing())[0].id, library);
    await Promise.all([repo.recordLibraryView('inbox'), repo.recordLibraryView(library)]);
    assert.deepEqual(new Set((await repo.recentBrowsing()).map((row: any) => row.id)), new Set(['inbox', library]));
    await repo.recordLibraryView('missing');
    assert.equal((await repo.recentBrowsing()).length, 2);
    assert.equal(db.raw.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
  } finally { clearTimeout(release); if (other.isTransaction) other.exec('ROLLBACK'); other.close(); db.raw.close(); }
});

test('emoji library covers survive backup restore and edits without changing existing covers', async () => {
  const source = await fixture(), destination = await fixture();
  try {
    const id = await source.repo.putLibrary('图案封面', '', '#c98f5d|1f331');
    const snapshot = await runtime.readBackupSnapshot(source.db, destination.db);
    await destination.db.withExclusiveTransactionAsync(tx => runtime.replaceBackupSnapshot(tx, snapshot));
    assert.equal((await destination.repo.libraries()).find((item: any) => item.id === id).cover, '#c98f5d|1f331');
    assert.equal((await destination.repo.libraries()).find((item: any) => item.id === 'inbox').cover, '#c98f5d');
    await destination.repo.putLibrary('新颜色', '', '#718994|1f331', id);
    assert.equal((await destination.repo.libraries()).find((item: any) => item.id === id).cover, '#718994|1f331');
    await destination.repo.putLibrary('无图案', '', '#718994', id);
    assert.equal((await destination.repo.libraries()).find((item: any) => item.id === id).cover, '#718994');
    await assert.rejects(destination.repo.putLibrary('无效', '', '#718994|not-an-emoji'), /无效/);
  } finally { source.db.raw.close(); destination.db.raw.close(); }
});

test('cover-only updates preserve library metadata and reject deleted or missing libraries', async () => {
  const { db, repo } = await fixture();
  try {
    const id = await repo.putLibrary('原名称', '原简介', '#c98f5d');
    await repo.updateLibraryCover(id, '#718994|1f64f');
    const saved = (await repo.libraries()).find((item: any) => item.id === id);
    assert.equal(saved.name, '原名称'); assert.equal(saved.description, '原简介');
    assert.equal(saved.cover, '#718994|1f64f');
    await assert.rejects(repo.updateLibraryCover('missing', '#718994'), /不存在/);
    await repo.trashLibrary(id);
    await assert.rejects(repo.updateLibraryCover(id, '#718994'), /回收站/);
  } finally { db.raw.close(); }
});
test('limited recent summaries preserve update order without returning rich text content', async () => {
  const { db, repo } = await fixture();
  try {
    for (let i = 0; i < 8; i++) {
      const id = await repo.create('note', 'inbox', `文档${i}`, content('长正文'.repeat(200)));
      await db.runAsync('UPDATE documents SET updated_at=?,pinned=? WHERE id=?', 1000+i, i === 0 ? 1 : 0, id);
    }
    const items = await repo.summaries({ presentation: 'note', order: 'recent', limit: 5 });
    assert.deepEqual(items.map((item: any) => item.title), ['文档7','文档6','文档5','文档4','文档3']);
    assert.ok(items.every((item: any) => item.content === undefined));
    assert.equal((await repo.summaries()).length, 8);
  } finally { db.raw.close(); }
});

test('library pins persist without changing content or other pins and survive backup restoration', async () => {
  const source = await fixture(), destination = await fixture();
  try {
    const a = await source.repo.putLibrary('A'), b = await source.repo.putLibrary('B');
    const note = await source.repo.create('note', a, '正文', content('内容'));
    await Promise.all([source.repo.setLibraryPinned(a, true), source.repo.setLibraryPinned(b, true)]);
    assert.ok((await source.repo.libraries()).filter((item: any) => [a,b].includes(item.id)).every((item: any) => item.pinned));
    const snapshot = await runtime.readBackupSnapshot(source.db, destination.db);
    await destination.db.withExclusiveTransactionAsync(tx => runtime.replaceBackupSnapshot(tx, snapshot));
    assert.equal((await destination.repo.libraries()).find((item: any) => item.id === a).pinned, true);
    await source.repo.setLibraryPinned(a, false);
    assert.equal((await source.repo.libraries()).find((item: any) => item.id === a).pinned, false);
    assert.equal((await source.repo.libraries()).find((item: any) => item.id === b).pinned, true);
    assert.equal((await source.repo.get(note)).title, '正文');
    await assert.rejects(source.repo.setLibraryPinned('missing', true), /不存在/);
    await source.repo.trashLibrary(b);
    await assert.rejects(source.repo.setLibraryPinned(b, true), /回收站/);
  } finally { source.db.raw.close(); destination.db.raw.close(); }
});
test('deleting a library moves only notes to trash and leaves memos independent', async () => {
  const { db, repo } = await fixture();
  try {
    const id = await repo.putLibrary('删除测试');
    const note = await repo.create('note', id, '笔记', content('笔记正文'));
    const memo = await repo.create('memo', id, '小记', content('小记正文'));
    await repo.trashLibrary(id);
    assert.equal((await repo.list({ libraryId: id })).length, 0);
    assert.deepEqual((await repo.list({ libraryId: id, trash: true })).map((d: any) => d.id), [note]);
    assert.equal((await repo.get(memo)).knowledgeBaseId, null);
    assert.equal((await repo.get(memo)).deletedAt, null);
    await repo.restoreLibrary(id);
    assert.equal((await repo.get(note)).title, '笔记');
    assert.equal((await repo.get(memo)).title, '小记');
    assert.equal((await repo.list({ libraryId: id })).length, 1);
  } finally { db.raw.close(); }
});

test('directory drag moves mixed siblings across multiple positions while keeping nested children intact', async () => {
  const { db, repo } = await fixture();
  try {
    const a = await repo.createGroup('inbox', 'A'), child = await repo.createGroup('inbox', '子节点', a);
    const note = await repo.create('note', 'inbox', '笔记', content('正文'));
    const b = await repo.createGroup('inbox', 'B');
    const nested = await repo.create('note', 'inbox', '子笔记', content('子正文')); await repo.moveDocument(nested, 'inbox', child);
    const entries = await repo.directory('inbox'), noteEntry = entries.find((item: any) => item.documentId === note).id;
    for (const [position, id] of [a,noteEntry,b].entries()) await db.runAsync('UPDATE directory_entries SET position=? WHERE id=?', position, id);
    const siblings = [a,noteEntry,b];
    await repo.moveDirectoryEntry(b, a, true, siblings);
    assert.deepEqual((await repo.directory('inbox')).filter((item: any) => item.parentId === null).map((item: any) => item.id), [b,a,noteEntry]);
    await repo.moveDirectoryEntry(a, noteEntry, false);
    const after = await repo.directory('inbox');
    assert.deepEqual(after.filter((item: any) => item.parentId === null).map((item: any) => item.id), [b,noteEntry,a]);
    assert.equal(after.find((item: any) => item.id === child).parentId, a);
    assert.equal(after.find((item: any) => item.documentId === nested).parentId, child);
    assert.equal((await repo.get(note)).title, '笔记');
    assert.equal((await repo.get(nested)).title, '子笔记');
  } finally { db.raw.close(); }
});
test('directory drag rejects changed sibling snapshots, cyclic/cross-library drops and removed targets', async () => {
  const { db, repo } = await fixture();
  try {
    const a = await repo.createGroup('inbox', 'A'), b = await repo.createGroup('inbox', 'B');
    const child = await repo.createGroup('inbox', '子节点', a);
    const other = await repo.putLibrary('其他库'), foreign = await repo.createGroup(other, '其他');
    const before = await repo.directory('inbox');
    await assert.rejects(repo.moveDirectoryEntry(a, b, false, before.filter((item: any) => item.parentId === null).map((item: any) => item.id).reverse()), /目录已变化/);
    await assert.rejects(repo.moveDirectoryEntry(a, child, false), /自身或子节点/);
    await assert.rejects(repo.moveDirectoryEntry(a, foreign, false), /同一知识库/);
    await assert.rejects(repo.moveDirectoryEntry(a, 'missing', false), /目录已变化/);
    assert.deepEqual(await repo.directory('inbox'), before);
    await repo.trashLibrary(other);
    await assert.rejects(repo.moveDirectoryEntry(a, foreign, false), /目录已变化/);
  } finally { db.raw.close(); }
});
test('directory drag rolls back all positions if any update fails', async () => {
  const { db, repo } = await fixture();
  try {
    const a = await repo.createGroup('inbox', 'A'), b = await repo.createGroup('inbox', 'B');
    await db.runAsync('UPDATE directory_entries SET position=0 WHERE id=?', a); await db.runAsync('UPDATE directory_entries SET position=1 WHERE id=?', b);
    const before = await repo.directory('inbox');
    db.raw.exec(`CREATE TRIGGER prevent_drag BEFORE UPDATE OF position ON directory_entries WHEN OLD.id='${a}' BEGIN SELECT RAISE(ABORT,'test failure'); END;`);
    await assert.rejects(repo.moveDirectoryEntry(b, a, true), /test failure/);
    assert.deepEqual(await repo.directory('inbox'), before);
  } finally { db.raw.close(); }
});

test('directory drag reparents a whole branch between notes, into an empty group and back to root', async () => {
  const { db, repo } = await fixture();
  try {
    const a = await repo.createGroup('inbox', 'A'), nested = await repo.createGroup('inbox', '嵌套', a);
    const b = await repo.createGroup('inbox', 'B'), empty = await repo.createGroup('inbox', '空节点');
    const first = await repo.create('note', 'inbox', '前', content('前正文'));
    const last = await repo.create('note', 'inbox', '后', content('后正文'));
    const childNote = await repo.create('note', 'inbox', '原子笔记', content('原正文'));
    await repo.moveDocument(first, 'inbox', b); await repo.moveDocument(last, 'inbox', b); await repo.moveDocument(childNote, 'inbox', nested);
    const originalContent = (await repo.get(childNote)).content;
    const original = await repo.directory('inbox');
    const firstId = original.find((x: any) => x.documentId === first).id, lastId = original.find((x: any) => x.documentId === last).id;
    await db.runAsync('UPDATE directory_entries SET position=0 WHERE id=?', firstId);
    await db.runAsync('UPDATE directory_entries SET position=1 WHERE id=?', lastId);
    await repo.moveDirectoryEntry(a, lastId, true, original.filter((x: any) => x.parentId === null).map((x: any) => x.id));
    let entries = await repo.directory('inbox');
    assert.deepEqual(entries.filter((x: any) => x.parentId === b).map((x: any) => x.id), [firstId,a,lastId]);
    assert.equal(entries.find((x: any) => x.id === nested).parentId, a);
    assert.equal(entries.find((x: any) => x.documentId === childNote).parentId, nested);
    await assert.rejects(repo.moveDirectoryEntry(a, nested, false, undefined, true), /自身或子节点/);
    await assert.rejects(repo.moveDirectoryEntry(a, a, false, undefined, true), /自身或子节点/);
    await assert.rejects(repo.moveDirectoryEntry(a, firstId, false, undefined, true), /笔记不能/);
    await repo.moveDirectoryEntry(a, empty, false, undefined, true);
    assert.equal((await repo.directory('inbox')).find((x: any) => x.id === a).parentId, empty);
    await repo.moveDirectoryEntry(a, b, true);
    entries = await repo.directory('inbox');
    assert.equal(entries.find((x: any) => x.id === a).parentId, null);
    assert.equal((await repo.get(childNote)).title, '原子笔记');
    assert.deepEqual((await repo.get(childNote)).content, originalContent);
  } finally { db.raw.close(); }
});
test('directory reparent rolls back parent and positions when destination updates fail', async () => {
  const { db, repo } = await fixture();
  try {
    const a = await repo.createGroup('inbox', 'A'), b = await repo.createGroup('inbox', 'B'), target = await repo.createGroup('inbox', '目标', b);
    const original = await repo.directory('inbox');
    db.raw.exec(`CREATE TRIGGER prevent_reparent BEFORE UPDATE OF position ON directory_entries WHEN OLD.id='${target}' BEGIN SELECT RAISE(ABORT,'destination failure'); END;`);
    await assert.rejects(repo.moveDirectoryEntry(a, target, true), /destination failure/);
    assert.deepEqual(await repo.directory('inbox'), original);
  } finally { db.raw.close(); }
});

test('sync selection is exclusive, persists with manual sync and retains inactive connection details', async () => {
  const { db, repo } = await fixture();
  try {
    assert.equal(await repo.selectedSync(), null);
    await repo.selectSyncConfiguration('s3', { autoSync: true, config: { bucket: 'notes' } });
    assert.equal(await repo.selectedSync(), 's3');
    assert.equal(await repo.preference('activeSync', null), 's3');
    await repo.selectSyncConfiguration('webdav', { autoSync: true });
    assert.equal(await repo.selectedSync(), 'webdav');
    assert.equal(await repo.preference('activeSync', null), 'webdav');
    assert.deepEqual(await repo.preference('syncConfiguration:s3', null), { autoSync: false, config: { bucket: 'notes' } });
    await repo.selectSyncConfiguration('s3', { autoSync: false });
    assert.equal(await repo.selectedSync(), 's3');
    assert.equal(await repo.preference('activeSync', 'missing'), null);
    assert.equal((await repo.preference('syncConfiguration:webdav', null)).autoSync, false);
  } finally { db.raw.close(); }
});
test('sync switch rolls back the selection and both configurations on failure', async () => {
  const { db, repo } = await fixture();
  try {
    await repo.selectSyncConfiguration('s3', { autoSync: true });
    db.raw.exec("CREATE TRIGGER prevent_sync BEFORE INSERT ON preferences WHEN NEW.key='selectedSync' BEGIN SELECT RAISE(ABORT,'switch failure'); END;");
    await assert.rejects(repo.selectSyncConfiguration('webdav', { autoSync: true }), /switch failure/);
    assert.equal(await repo.selectedSync(), 's3');
    assert.equal(await repo.preference('activeSync', null), 's3');
    assert.equal((await repo.preference('syncConfiguration:s3', null)).autoSync, true);
    assert.equal(await repo.preference('syncConfiguration:webdav', null), null);
  } finally { db.raw.close(); }
});

test('page writes wait for a separate-connection WAL transaction across repository instances', async () => {
  const path = join(temporary, 'concurrent-pages.db');
  const db = new SQLite(); db.raw.close(); db.raw = new DatabaseSync(path);
  await runtime.initializeDatabase(db);
  db.withExclusiveTransactionAsync = async action => {
    const tx = new SQLite(); tx.raw.close(); tx.raw = new DatabaseSync(path);
    tx.raw.exec('BEGIN');
    try { await action(tx); tx.raw.exec('COMMIT'); }
    catch (error) { tx.raw.exec('ROLLBACK'); throw error; }
    finally { tx.raw.close(); }
  };
  const syncRepo = new runtime.DocumentRepository(db);
  const pageRepo = new runtime.DocumentRepository(db);
  const wrappedRepo = new runtime.DocumentRepository(syncRepo.db);
  assert.equal(syncRepo.db, pageRepo.db);
  assert.equal(syncRepo.db, wrappedRepo.db);
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  const transaction = syncRepo.db.withExclusiveTransactionAsync(async (tx: SQLite) => {
    await tx.getFirstAsync('SELECT count(*) FROM preferences');
    entered(); await gate;
    await tx.runAsync('INSERT INTO preferences VALUES(?,?)', 'sync-result', 'true');
  });
  try {
    await started;
    let wrote = false;
    const navigation = pageRepo.setPreference('lastLocation', '/memos').then(() => { wrote = true; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(wrote, false, 'navigation must not invalidate the transaction snapshot');
    assert.ok(await pageRepo.libraries(), 'reads remain available while a write waits');
    release(); await Promise.all([transaction, navigation]);
    assert.equal(await pageRepo.preference('lastLocation', ''), '/memos');
    assert.equal(await pageRepo.preference('sync-result', false), true);
  } finally { release(); await transaction; db.raw.close(); }
});

test('failed queued transaction rolls back once and releases subsequent page writes', async () => {
  const { db, repo } = await fixture();
  let attempts = 0;
  try {
    const failure = repo.db.withExclusiveTransactionAsync(async (tx: SQLite) => {
      attempts++;
      await tx.runAsync('INSERT INTO preferences VALUES(?,?)', 'rolled-back', 'true');
      throw new Error('deliberate transaction failure');
    });
    const next = repo.setPreference('lastLocation', '/');
    await assert.rejects(failure, /deliberate/); await next;
    assert.equal(attempts, 1);
    assert.equal(await repo.preference('rolled-back', false), false);
    assert.equal(await repo.preference('lastLocation', ''), '/');
  } finally { db.raw.close(); }
});

test('oldest memo pagination preserves tied timestamps and filter scope', async () => {
  const { db, repo } = await fixture();
  try {
    for (let index = 0; index < 7; index++) {
      const id = await repo.create('memo', 'inbox', `memo ${index}`, content(`memo ${index}`));
      await repo.metadata(id, { tags: ['排序'] });
      await db.runAsync('UPDATE documents SET updated_at=? WHERE id=?', Math.floor(index / 2), id);
    }
    await repo.create('note', 'inbox', 'excluded', content('excluded'));
    const options = { presentation: 'memo', tag: '排序', order: 'oldest' };
    const expected = await repo.list(options);
    const found: string[] = [];
    let cursor;
    do {
      const page = await repo.page(options, cursor, 2);
      found.push(...page.items.map((item: any) => item.id));
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(found.length, 7);
    assert.equal(await repo.count({ presentation: 'memo', query: '排序' }), 7);
    assert.deepEqual(found, expected.map((item: any) => item.id));
    assert.deepEqual(expected.map((item: any) => item.updatedAt), [0, 0, 1, 1, 2, 2, 3]);
    const first = await repo.page(options, undefined, 2);
    await assert.rejects(repo.page({ ...options, order: 'recent' }, first.nextCursor, 2), /分页位置无效/);
  } finally { db.raw.close(); }
});

test('memo archive persists, filters pages, restores, and leaves original content intact', async () => {
  const { db, repo } = await fixture();
  try {
    const one = await repo.create('memo', 'inbox', 'one', content('body'));
    const two = await repo.create('memo', 'inbox', 'two', content('other'));
    const before = await repo.get(one);
    await repo.archiveMemos([one, two], true);
    assert.equal(await repo.count({ presentation: 'memo' }), 0);
    assert.equal(await repo.count({ presentation: 'memo', archived: true }), 2);
    const reopened = new runtime.DocumentRepository(db);
    assert.equal((await reopened.page({ presentation: 'memo', archived: true })).items.length, 2);
    assert.deepEqual(await repo.get(one), before);
    await repo.archiveMemos([one], false);
    assert.deepEqual((await repo.list({ presentation: 'memo' })).map((d: any) => d.id), [one]);
    assert.deepEqual((await repo.list({ presentation: 'memo', archived: true })).map((d: any) => d.id), [two]);
    await assert.rejects(repo.archiveMemos([one, 'missing'], true), /不存在/);
    assert.equal(await repo.count({ presentation: 'memo' }), 1);
  } finally { db.raw.close(); }
});

test('seasonal covers survive cover update and backup restore', async () => {
  const source = await fixture(), destination = await fixture();
  try {
    const id = await source.repo.putLibrary('四季', '简介', '#c98f5d');
    for (const season of ['spring', 'summer', 'autumn', 'winter', 'mountains', 'sailboat', 'moonlight', 'wheat', 'irises', 'woodland', 'spring-garden', 'summer-pond', 'autumn-river', 'winter-snow']) {
      const cover = `#c98f5d|image:${season}`;
      await source.repo.updateLibraryCover(id, cover);
      const snapshot = await runtime.readBackupSnapshot(source.db, destination.db);
      await destination.db.withExclusiveTransactionAsync(tx => runtime.replaceBackupSnapshot(tx, snapshot));
      const restored = (await destination.repo.libraries()).find((item: any) => item.id === id);
      assert.equal(restored.cover, cover);
      assert.equal(restored.name, '四季');
      assert.equal(restored.description, '简介');
    }
  } finally { source.db.raw.close(); destination.db.raw.close(); }
});
