import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoPreview } from '../src/domain/memo';
test('memo preview preserves newlines and distinguishes checked and unchecked tasks', () => {
  const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
  const text = memoPreview({ type: 'doc', content: [line('第一段'), line('第二段'), { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [line('已完成')] }, { type: 'taskItem', attrs: { checked: false }, content: [line('待处理')] }] }, { type: 'image', attrs: { assetId: 'image' } }] });
  assert.equal(text, '第一段\n第二段\n☑ 已完成\n☐ 待处理');
});

import { withoutEmptyTaskTail } from '../src/domain/memo';
import type { ContentNode } from '../src/domain/document';

test('publishing omits empty task continuations without mutating the input draft', () => {
  const item = (text: string): ContentNode => ({ type: 'taskItem', attrs: { checked: false }, content: [
    { type: 'paragraph', content: text ? [{ type: 'text', text }] : [] },
  ] });
  const draft = { type: 'doc', content: [
    { type: 'taskList', content: [item('第一件事'), item('第二件事'), item(' '), item('')] },
    { type: 'paragraph' },
  ] };
  const published = withoutEmptyTaskTail(draft);
  assert.equal(memoPreview(published), '☐ 第一件事\n☐ 第二件事');
  assert.equal(draft.content[0].content?.length, 4);
  assert.equal(published.content?.[1], draft.content[1]);
});

test('checked tasks, images, nested items and an untouched initial task are preserved', () => {
  const blank = { type: 'taskItem', content: [{ type: 'paragraph' }] };
  for (const item of [
    { ...blank, attrs: { checked: true } },
    { type: 'taskItem', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { assetId: 'a' } }] }] },
    { type: 'taskItem', content: [{ type: 'paragraph' }, { type: 'taskList', content: [blank] }] },
  ]) {
    const doc = { type: 'doc', content: [{ type: 'taskList', content: [blank, item] }] };
    assert.equal(withoutEmptyTaskTail(doc), doc);
  }
  const empty = { type: 'doc', content: [{ type: 'taskList', content: [blank] }] };
  assert.equal(withoutEmptyTaskTail(empty), empty);
});
