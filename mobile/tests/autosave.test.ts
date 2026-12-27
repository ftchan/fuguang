import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Autosave, type SaveStatus } from '../src/editor/Autosave';
import { canEdit } from '../src/domain/document';

test('changes during an in-flight snapshot are saved by a second serialized write', async () => {
  let release!: () => void;
  let count = 0;
  const statuses: SaveStatus[] = [];
  const saver = new Autosave(async () => {
    count++;
    if (count === 1) await new Promise<void>(resolve => { release = resolve; });
  }, s => statuses.push(s));
  saver.changed();
  const flush = saver.flush();
  saver.changed();
  release();
  await flush;
  assert.equal(count, 2);
  assert.equal(statuses.at(-1), 'saved');
  saver.dispose();
});

test('failure stays dirty and can be retried without another keystroke', async () => {
  let fail = true;
  const statuses: SaveStatus[] = [];
  const saver = new Autosave(async () => { if (fail) throw new Error('disk full'); }, s => statuses.push(s));
  saver.changed();
  await assert.rejects(saver.flush(), /disk full/);
  assert.equal(statuses.at(-1), 'error');
  fail = false;
  await saver.flush();
  assert.equal(statuses.at(-1), 'saved');
  saver.dispose();
});

test('simultaneous flush calls do not write snapshots concurrently', async () => {
  let count = 0;
  const saver = new Autosave(async () => { count++; }, () => {});
  saver.changed();
  await Promise.all([saver.flush(), saver.flush(), saver.flush()]);
  assert.equal(count, 1);
  saver.dispose();
});

test('continuous changes flush by maximum delay', async () => {
  let saved = false;
  const saver = new Autosave(async () => { saved = true; }, () => {}, 100, 30);
  const interval = setInterval(() => saver.changed(), 5);
  await new Promise(resolve => setTimeout(resolve, 70));
  clearInterval(interval);
  saver.dispose();
  assert.equal(saved, true);
});

test('new types and higher content versions cannot enter the editable editor', () => {
  const payload = { type: 'doc' };
  assert.equal(canEdit({ type: 'richtext', schemaVersion: 1, payload }), true);
  assert.equal(canEdit({ type: 'richtext', schemaVersion: 2, payload }), false);
  assert.equal(canEdit({ type: 'mindmap', schemaVersion: 1, payload }), false);
});

test('composition snapshot failure retains dirty changes until a successful retry', async () => {
  let composing = true, writes = 0;
  const saver = new Autosave(async () => { if (composing) throw new Error('请先确认候选词'); writes++; }, () => {});
  saver.changed();
  await assert.rejects(saver.flush(), /候选词/);
  composing = false;
  await saver.flush();
  assert.equal(writes, 1);
  saver.dispose();
});
