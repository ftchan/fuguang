import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { memoDraftStore } from '../src/storage/memoDraft';
import type { DocumentRepository } from '../src/storage/DocumentRepository';
test('Closing new memo and task keeps independent drafts without accessing documents', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(
    'CREATE TABLE editor_drafts(id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, content TEXT NOT NULL, updated_at INTEGER NOT NULL)',
  );
  const repo = {
    db: {
      getFirstAsync: async (sql: string, id: string) => sqlite.prepare(sql).get(id),
      runAsync: async (sql: string, ...values: string[]) => sqlite.prepare(sql).run(...values),
    },
  } as unknown as DocumentRepository;
  try {
    const memo = memoDraftStore(repo, false),
      task = memoDraftStore(repo, true);
    const initial = { payload: { type: 'doc', content: [{ type: 'paragraph' }] }, tags: ['标签'], tagDraft: '草' };
    await memo.write(initial);
    await task.write({ ...initial, tagDraft: '待办' });
    await memo.write({ ...initial, tagDraft: '草稿' });
    assert.deepEqual(await memoDraftStore(repo, false).read(), { ...initial, tagDraft: '草稿' });
    await memo.clear();
    assert.equal(await memo.read(), undefined);
    assert.equal((await task.read())?.tagDraft, '待办');
  } finally {
    sqlite.close();
  }
});
