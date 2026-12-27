import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flattenDirectory } from '../src/domain/directory';
import type { DirectoryEntry } from '../src/domain/document';
const row = (id: string, parentId: string | null = null, documentId: string | null = null): DirectoryEntry => ({ id, parentId, documentId, name: id, knowledgeBaseId: 'inbox', position: 0 });
test('directory flattening preserves sibling order and independent collapsed state', () => {
  const entries = [row('root'), row('child', 'root'), row('nested', 'child', 'doc'), row('leaf', 'root', 'note'), row('other')];
  assert.deepEqual(flattenDirectory(entries).map(r => r.item.id), ['root', 'child', 'leaf', 'other']);
  assert.deepEqual(flattenDirectory(entries, { root: false }).map(r => r.item.id), ['root', 'other']);
  assert.deepEqual(flattenDirectory(entries, { child: true }).map(r => [r.item.id, r.depth]), [['root', 0], ['child', 1], ['nested', 2], ['leaf', 1], ['other', 0]]);
  assert.deepEqual(flattenDirectory(entries, {}, true).map(r => r.item.id), ['root', 'child', 'other']);
});
test('10000 nested directory groups do not overflow the JS call stack', () => {
  const entries = Array.from({ length: 10000 }, (_, index) => row(String(index), index ? String(index - 1) : null));
  const flat = flattenDirectory(entries, {}, true);
  assert.equal(flat.length, 10000); assert.equal(flat.at(-1)?.depth, 9999);
  assert.equal(flattenDirectory([row('root'), row('root', 'root')], {}, true).length, 1);
});

import { projectDirectoryDrag } from '../src/domain/directory';
test('drag projection creates one row of space before or after a sibling without changing source data', () => {
  const rows = flattenDirectory([row('a'), row('a-child', 'a', 'note'), row('b'), row('b-child', 'b', 'note2'), row('c')]);
  const preview = projectDirectoryDrag(rows, 'a', { id: 'b', before: false });
  assert.deepEqual(preview.map(value => value.item.id), ['b','b-child','a','c']);
  assert.equal(preview.filter(value => value.placeholder).length, 1);
  assert.equal(preview.find(value => value.placeholder)?.item.name, 'a');
  assert.deepEqual(rows.map(value => value.item.id), ['a','a-child','b','b-child','c']);
  assert.deepEqual(projectDirectoryDrag(rows, 'c', { id: 'b', before: true }).map(value => value.item.id), ['a','a-child','c','b','b-child']);
});
test('dragging to the original location reuses its only placeholder, including before-next and after-previous', () => {
  const rows = flattenDirectory([row('a'), row('b'), row('b-child','b','note'), row('c')]);
  for (const target of [undefined, { id: 'b', before: true }, { id: 'a', before: false }, { id: 'c', before: true }]) {
    const preview = projectDirectoryDrag(rows, 'b', target);
    assert.deepEqual(preview.map(value => value.item.id), ['a','b','c']);
    assert.equal(preview.filter(value => value.placeholder).length, 1);
  }
});
test('placeholder follows target parent indentation but ignores descendant targets', () => {
  const rows = flattenDirectory([row('root'),row('x','root','x-note'),row('y','root','y-note'),row('other')]);
  const preview = projectDirectoryDrag(rows, 'x', { id: 'y', before: false });
  assert.deepEqual(preview.map(value => value.item.id), ['root','y','x','other']);
  assert.equal(preview.find(value => value.placeholder)?.depth, 1);
  const rootDrop = projectDirectoryDrag(rows, 'x', { id: 'other', before: false });
  assert.deepEqual(rootDrop.map(value => value.item.id), ['root','y','other','x']);
  assert.equal(rootDrop.find(value => value.placeholder)?.depth, 0);
  assert.equal(rootDrop.find(value => value.placeholder)?.item.parentId, null);
  assert.deepEqual(projectDirectoryDrag(rows, 'root', { id: 'x', before: false }).map(value => value.item.id), ['root','other']);
});

import { restoreDirectoryDrag } from '../src/domain/directory';
test('dropping a lifted group between another parent children restores its subtree depth and open state', () => {
  const source = [row('a'),row('sub','a'),row('note','sub','doc'),row('b'),row('b1','b','one'),row('b2','b','two')];
  const flat = flattenDirectory(source, { sub: true });
  const target = { id: 'b2', before: true };
  const gap = projectDirectoryDrag(flat, 'a', target);
  assert.deepEqual(gap.map(value => value.item.id), ['b','b1','a','b2']);
  assert.equal(gap.find(value => value.placeholder)?.depth, 1);
  const restored = restoreDirectoryDrag(flat, 'a', target);
  assert.deepEqual(restored.map(value => [value.item.id,value.depth]), [['b',0],['b1',1],['a',1],['sub',2],['note',3],['b2',1]]);
  assert.equal(restored.find(value => value.item.id === 'a')?.open, true);
  assert.equal(restored.find(value => value.item.id === 'sub')?.open, true);
  const closed = flattenDirectory(source, { a: false });
  assert.equal(restoreDirectoryDrag(closed, 'a', target).find(value => value.item.id === 'a')?.open, false);
});
test('inside a folder creates a first-child gap without altering the source expansion snapshot', () => {
  const flat = flattenDirectory([row('a'),row('b'),row('child','b','doc')]);
  const target = { id: 'b', before: false, inside: true };
  const gap = projectDirectoryDrag(flat, 'a', target);
  assert.deepEqual(gap.map(value => value.item.id), ['b','a','child']);
  assert.equal(gap.find(value => value.placeholder)?.item.parentId, 'b');
  assert.equal(gap.find(value => value.placeholder)?.depth, 1);
  assert.equal(flat.find(value => value.item.id === 'a')?.depth, 0);
});
