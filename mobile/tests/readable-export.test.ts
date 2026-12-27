import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
let readableHtml: typeof import('../src/domain/ReadableExport').readableHtml, temporary: string;
before(async () => { temporary = await mkdtemp(join(tmpdir(), 'shiye-export-')); await build({ entryPoints: ['src/domain/ReadableExport.ts'], bundle: true, platform: 'node', format: 'esm', outfile: join(temporary, 'export.mjs'), plugins: [{ name: 'uuid', setup(builder) { builder.onResolve({ filter: /^expo-crypto$/ }, () => ({ path: 'uuid', namespace: 'uuid' })); builder.onLoad({ filter: /.*/, namespace: 'uuid' }, () => ({ contents: "export { randomUUID } from 'node:crypto';" })); } }] }); ({ readableHtml } = await import(pathToFileURL(join(temporary, 'export.mjs')).href)); });
after(async () => { if (temporary) await rm(temporary, { recursive: true, force: true }); });
import type { Document } from '../src/domain/document';
const document = (payload: Document['content']): Document => ({ id: 'id', knowledgeBaseId: 'inbox', title: '<script>标题</script>', content: payload, revision: 1, createdAt: 1, updatedAt: 1, deletedAt: null, deleteBatchId: null, pinned: false, tags: [], presentation: 'note', searchText: '' });
test('HTML export escapes source HTML and disallows active image/link schemes', () => {
  const result = readableHtml([document({ type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script>' }] }, { type: 'paragraph', content: [{ type: 'text', text: '链接', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] } })], {});
  assert.ok(!result.html.includes('<script>'));
  assert.ok(!result.html.includes('href="javascript:'));
  assert.ok(result.html.includes('&lt;script&gt;'));
});
test('unknown formats are exported with their original payload and a warning', () => {
  const result = readableHtml([document({ type: 'future', schemaVersion: 9, payload: { type: 'unknown', attrs: { retained: '原始数据' } } })], {});
  assert.ok(result.html.includes('原始数据'));
  assert.equal(result.warnings.length, 1);
});
