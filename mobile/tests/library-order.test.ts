import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortLibraries } from '../src/domain/libraryOrder';
import type { KnowledgeBase } from '../src/domain/document';
test('library pins take precedence in every sort without mutating the source list', () => {
  const input = [
    { id: 'a', name: 'A', pinned: false, createdAt: 3, updatedAt: 30 },
    { id: 'b', name: 'B', pinned: true, createdAt: 1, updatedAt: 10 },
    { id: 'c', name: 'C', pinned: false, createdAt: 2, updatedAt: 20 },
  ] as KnowledgeBase[];
  for (const mode of ['name', 'updated', 'created'] as const) assert.equal(sortLibraries(input, mode)[0].id, 'b');
  assert.deepEqual(input.map(item => item.id), ['a','b','c']);
  assert.deepEqual(sortLibraries(input, 'updated').map(item => item.id), ['b','a','c']);
  assert.deepEqual(sortLibraries(input.map(item => ({ ...item, pinned: false })), 'name').map(item => item.id), ['a','b','c']);
});
