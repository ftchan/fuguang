import assert from 'node:assert/strict';
import test from 'node:test';
import { Schema } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { DecorationSet } from '@tiptap/pm/view';
import { noteSpacing } from '../editor-web/noteSpacing';

const schema = new Schema({ nodes: {
  doc: { content: 'block+' },
  paragraph: { group: 'block', content: 'inline*' },
  heading: { group: 'block', content: 'inline*' },
  hardBreak: { group: 'inline', inline: true },
  text: { group: 'inline' },
  codeBlock: { group: 'block', content: 'text*', code: true },
  blockquote: { group: 'block', content: 'block+' },
  table: { group: 'block', atom: true },
} });
const p = (text = '') => schema.node('paragraph', null, text ? schema.text(text) : null);
const br = schema.node('hardBreak');
const gap = schema.node('paragraph', null, br);

function spacers(state: EditorState, active = false) {
  const plugin = noteSpacing(() => active);
  const set = plugin.props.decorations!.call(plugin, state) as DecorationSet;
  return set.find().map(d => [d.from, (d as any).type.attrs.class]).filter(([, name]) => name.startsWith('note-spacer'));
}

test('纯换行、空标题和不换行空格只占一个间距，首尾不叠加，正文不变', () => {
  const doc = schema.node('doc', null, [gap, p('甲'), gap, p('\u00a0'), schema.node('heading'), p('乙'), p()]);
  const json = doc.toJSON();
  assert.deepEqual(spacers(EditorState.create({ doc })), [
    [0, 'note-spacer note-spacer-zero'], [6, 'note-spacer'], [9, 'note-spacer note-spacer-zero'],
    [12, 'note-spacer note-spacer-zero'], [17, 'note-spacer note-spacer-zero'],
  ]);
  assert.deepEqual(doc.toJSON(), json);
});

test('编辑光标所在的空行恢复原高，阅读选区不改变版式', () => {
  const doc = schema.node('doc', null, [p('甲'), gap, p('乙')]);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
  assert.deepEqual(spacers(state, true), []);
  assert.deepEqual(spacers(state), [[3, 'note-spacer']]);
  assert.deepEqual(spacers(state.apply(state.tr.insertText('字'))), []);
});

test('保留文中换行、代码空行、引用内部和表格出口，空文档保留可输入首行', () => {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, [schema.text('甲'), br, schema.text('乙')]),
    schema.node('codeBlock', null, schema.text('\n\n')), schema.node('blockquote', null, [gap]),
    schema.node('table'), p(),
  ]);
  assert.deepEqual(spacers(EditorState.create({ doc })), []);
  assert.deepEqual(spacers(EditorState.create({ doc: schema.node('doc', null, [p()]) })), []);
});
