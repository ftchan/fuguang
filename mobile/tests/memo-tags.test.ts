import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMemoTags, ignoredMemoBodyTags, memoTagSuggestions, newMemoTag, savedMemoTags, splitMemoTagInput } from '../src/domain/memoTags';
test('memo tag input handles Chinese/English commas, spaces and pasted multiple tokens without losing the draft', () => {
  assert.deepEqual(splitMemoTagInput('#产品，设计 阅读'), { completed: ['产品', '设计'], draft: '阅读' });
  assert.deepEqual(splitMemoTagInput('产品,设计 '), { completed: ['产品', '设计'], draft: '' });
  assert.deepEqual(splitMemoTagInput('阅读'), { completed: [], draft: '阅读' });
});
test('new tags strip hash prefixes, deduplicate and limit to twelve complete Unicode characters', () => {
  assert.equal(newMemoTag(' ##阅读 '), '阅读'); assert.equal(newMemoTag('##'), '');
  const emoji = '🌱'.repeat(15); assert.equal(newMemoTag(emoji), '🌱'.repeat(12));
  assert.deepEqual(addMemoTags(['阅读'], ['#阅读', '设计', '设计', ' ']), ['阅读', '设计']);
});
test('suggestions use real existing tags, omit selected ones, filter queries and show at most eight', () => {
  const all = ['阅读', '设计', ...Array.from({ length: 12 }, (_, i) => `产品${i}`)];
  assert.equal(memoTagSuggestions(all, ['阅读'], '').suggestions.length, 8);
  assert.deepEqual(memoTagSuggestions(all, [], '设计'), { query: '设计', isNew: false, suggestions: ['设计'] });
  assert.equal(memoTagSuggestions(all, [], '新标签').isNew, true);
  assert.equal(memoTagSuggestions(all, ['阅读'], '#阅读').isNew, false);
});
test('save includes the pending draft and preserves legacy tags longer than the new-input limit', () => {
  const legacy = '旧版本创建的完整长标签不能截断';
  assert.deepEqual(savedMemoTags([legacy, '阅读'], '新标签', '', new Set()), [legacy, '阅读', '新标签']);
  assert.deepEqual(savedMemoTags([], '新标签，设计', '', new Set()), ['新标签', '设计']);
});
test('explicit removal can clear all tags and suppress same-name body hashtags across reopening', () => {
  assert.deepEqual(savedMemoTags([], '', '正文 #阅读 #设计', new Set(['阅读', '设计'])), []);
  const before = savedMemoTags(['设计'], '', '正文 #阅读 #设计', new Set(['阅读'])); assert.deepEqual(before, ['设计']);
  const absentBodyTags = ignoredMemoBodyTags(before, '正文 #阅读 #设计');
  assert.deepEqual(savedMemoTags(before, '', '正文 #阅读 #设计', absentBodyTags), ['设计']);
});
