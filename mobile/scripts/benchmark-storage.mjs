import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir, cpus, platform, arch, totalmem } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

// Isolated, disposable database. Never reads or replaces an application's data.
const temporary = await mkdtemp(join(tmpdir(), 'shiye-storage-benchmark-'));
let raw;
try {
  const outfile = join(temporary, 'storage.mjs');
  await build({ stdin: { contents: `export { DocumentRepository } from './src/storage/DocumentRepository'; export { initializeDatabase } from './src/storage/database';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile, plugins: [{ name: 'uuid', setup(builder) { builder.onResolve({ filter: /^expo-crypto$/ }, () => ({ path: 'uuid', namespace: 'uuid' })); builder.onLoad({ filter: /.*/, namespace: 'uuid' }, () => ({ contents: "export { randomUUID } from 'node:crypto'" })); } }] });
  const { DocumentRepository, initializeDatabase } = await import(pathToFileURL(outfile).href);
  raw = new DatabaseSync(join(temporary, 'baseline.db'));
  const db = {
    execAsync: async sql => raw.exec(sql),
    runAsync: async (sql, ...args) => raw.prepare(sql).run(...args),
    getFirstAsync: async (sql, ...args) => raw.prepare(sql).get(...args) ?? null,
    getAllAsync: async (sql, ...args) => raw.prepare(sql).all(...args),
    withExclusiveTransactionAsync: async action => { raw.exec('BEGIN IMMEDIATE'); try { await action(db); raw.exec('COMMIT'); } catch (error) { raw.exec('ROLLBACK'); throw error; } },
  };
  await initializeDatabase(db);
  const repo = new DocumentRepository(db);
  const insert = raw.prepare('INSERT INTO documents(id,knowledge_base_id,title,type,presentation,revision,created_at,updated_at,tags,search_text) VALUES(?,?,?,?,?,1,?,?,?,?)');
  const contents = raw.prepare('INSERT INTO document_contents VALUES(?,1,1,?)');
  const paragraph = text => ({ type: 'paragraph', attrs: { id: 'block' }, content: [{ type: 'text', text }] });
  const text = '离线知识库查询与内容存储基线。'.repeat(40).slice(0, 500);
  const now = Date.now();
  raw.exec('BEGIN');
  for (let index = 0; index < 10000; index++) {
    const id = `baseline-${index}`, title = `基线文档 ${index}`, extra = index % 100 === 0 ? ' 命中关键词' : '';
    insert.run(id, 'inbox', title, 'richtext', index % 4 === 0 ? 'memo' : 'note', now - index, now - index, index % 10 === 0 ? '["筛选"]' : '[]', `${title} ${text}${extra}`);
    contents.run(id, JSON.stringify({ type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [paragraph(text + extra)] } }));
  }
  raw.exec('COMMIT');
  const longId = await repo.create('note', 'inbox', '长文 50000 字与 20 个图片引用', { type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [paragraph('长'.repeat(50000)), ...Array.from({ length: 20 }, (_, index) => ({ type: 'image', attrs: { assetId: `image-${index}`, src: `asset://image-${index}` } }))] } });
  const samples = [];
  async function measure(name, action) {
    await action();
    const durations = []; let result;
    for (let index = 0; index < 7; index++) { const start = performance.now(); result = await action(); durations.push(performance.now() - start); }
    durations.sort((a, b) => a - b);
    samples.push({ name, results: Array.isArray(result) ? result.length : 1, p50Ms: +durations[3].toFixed(2), p95Ms: +durations[6].toFixed(2) });
  }
  await measure('page-first-64', async () => (await repo.page()).items);
  const firstPage = await repo.page();
  await measure('page-next-64', async () => (await repo.page({}, firstPage.nextCursor)).items);
  await measure('recent-50', () => repo.list({ limit: 50, order: 'recent' }));
  await measure('all-10001', () => repo.list());
  await measure('memo-2500', () => repo.list({ presentation: 'memo', order: 'created' }));
  await measure('selective-chinese-search-100', () => repo.list({ query: '命中关键词' }));
  await measure('broad-chinese-search-10000', () => repo.list({ query: '基线' }));
  await measure('exact-tag-1000', () => repo.list({ tag: '筛选' }));
  await measure('long-json-50000-chars-20-image-references', () => repo.get(longId));
  await repo.setPreference('hiddenData', { documents: Array.from({ length: 5000 }, (_, index) => `baseline-${index}`), libraries: [] });
  await measure('hidden-5000-recent-50', () => repo.list({ limit: 50, order: 'recent' }));
  const report = {
    recordedAt: new Date().toISOString(), environment: { node: process.version, platform: platform(), architecture: arch(), cpu: cpus()[0].model, memoryGiB: +(totalmem() / 1024 ** 3).toFixed(1), sqlite: raw.prepare('SELECT sqlite_version() AS version').get().version },
    dataset: { normalDocuments: 10000, normalBodyCharacters: text.length, longDocuments: 1, longBodyCharacters: 50000, longImageReferences: 20, actualImageFiles: 0, sqliteStorage: 'temporary disk file, WAL', repetitions: 7 },
    limitations: ['Host Node/SQLite repository timing only; not Android bridge, UI, image decoding, or WebView timing.', 'Twenty images are references only. No actual image loading or device memory measurements.', 'Search and memos use keyset pages of 64 records; full exports iterate all pages. Total list output is no longer capped at 10000.'],
    samples,
  };
  const output = JSON.stringify(report, null, 2) + '\n';
  const flag = process.argv.indexOf('--output');
  if (flag >= 0) { if (!process.argv[flag + 1]) throw new Error('--output requires a path'); await writeFile(process.argv[flag + 1], output); }
  process.stdout.write(output);
} finally { raw?.close(); await rm(temporary, { recursive: true, force: true }); }
