import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Schema } from '@tiptap/pm/model';
import { memoCaretPosition } from '../src/services/memoCaret';
const schema = new Schema({ nodes: {
  doc: { content: 'paragraph+' },
  paragraph: { content: 'inline*', group: 'block' },
  text: { group: 'inline' },
  hardBreak: { inline: true, group: 'inline' },
} });
test('memo caret follows the last character, not trailing breaks or empty paragraphs', () => {
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '你好🙂' }, { type: 'hardBreak' }] },
    { type: 'paragraph' },
  ] });
  const before = doc.toJSON();
  assert.equal(memoCaretPosition(doc), 5);
  assert.deepEqual(doc.toJSON(), before);
});
test('empty memo keeps a valid text cursor position', () => {
  const doc = schema.node('doc', null, [schema.node('paragraph')]);
  assert.equal(memoCaretPosition(doc), 1);
});
