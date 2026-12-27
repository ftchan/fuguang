import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Schema } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { taskKey } from '../src/editor/taskKeys';
const schema = new Schema({ nodes: {
  doc: { content: 'block+' }, text: { group: 'inline' },
  paragraph: { group: 'block', content: 'inline*' },
  taskList: { group: 'block', content: 'taskItem+' },
  taskItem: { content: 'paragraph block*', attrs: { checked: { default: false } } },
} });
function fixture(text = '', offset = 0) {
  const paragraph = schema.nodes.paragraph.create(null, text ? schema.text(text) : undefined);
  const doc = schema.nodes.doc.create(null, schema.nodes.taskList.create(null, schema.nodes.taskItem.create({ checked: true }, paragraph)));
  return EditorState.create({ schema, doc, selection: TextSelection.create(doc, 3 + offset) });
}
test('empty task Enter is delegated to the shared list shortcut', () => {
  assert.equal(taskKey(fixture(), 'Enter', () => assert.fail()), false);
});
for (const text of ['', '正文']) test(`Backspace at task start lifts paragraph and removes indent (${text || 'empty'})`, () => {
  let state = fixture(text);
  assert.equal(taskKey(state, 'Backspace', tr => { state = state.apply(tr); }), true);
  assert.equal(state.doc.firstChild!.type.name, 'paragraph'); assert.equal(state.doc.textContent, text);
  assert.equal(state.selection.from, 1);
});
test('Nonempty Enter and Backspace inside text fall through to normal editing', () => {
  const state = fixture('正文', 1);
  assert.equal(taskKey(state, 'Enter', () => assert.fail()), false);
  assert.equal(taskKey(state, 'Backspace', () => assert.fail()), false);
});
