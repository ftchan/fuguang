import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactMemoPreview } from '../src/services/memoPreview';

test('preview trims trailing blank paragraphs and breaks without mutating saved content', () => {
  const doc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '你好' }, { type: 'hardBreak' }] },
    { type: 'paragraph', content: [{ type: 'hardBreak' }] },
    { type: 'paragraph' },
  ] };
  const original = JSON.stringify(doc);
  assert.deepEqual(compactMemoPreview(doc).content, [{ type: 'paragraph', content: [{ type: 'text', text: '你好' }] }]);
  assert.equal(JSON.stringify(doc), original);
});

test('preview preserves internal spacing and trailing media', () => {
  const doc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '第一段' }] },
    { type: 'paragraph' },
    { type: 'paragraph', content: [{ type: 'text', text: '第二段' }] },
    { type: 'image', attrs: { src: 'asset://example' } },
  ] };
  assert.deepEqual(compactMemoPreview(doc), doc);
});
